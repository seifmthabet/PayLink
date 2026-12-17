import type {
  Envelope,
  PaymentCompleted,
  PaymentFailed,
  PaymentOutcome,
  PaymentOutcomePort,
  PaymentOutcomeResult,
  PaymentOutcomeStatus,
  PaymentStatus,
  PaymentUnknown,
} from '@repo/contracts';
import type { Clock } from '@repo/shared-kernel';

import {
  ConflictDomainError,
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import { failureDetailsForCode } from '../domain/payment-failure-reason.js';
import { isFinalStatus } from '../domain/payment-status.js';
import type { Payment } from '../domain/payment.js';
import { PaymentTrigger } from '../domain/payment-trigger.js';
import type {
  BillerOutcomeLogger,
  BillerTimeoutRecorder,
  BillerCallbackEvent,
  BillerOutcomeSettlement,
  PaymentOutcomeTransactionContext,
  PaymentOutcomeTransactionPort,
  PaymentTimeoutInput,
  PaymentTimeoutResult,
} from './biller-outcome.port.js';

const SYSTEM_ACTOR = 'system:biller-outcome';

class DuplicateBillerCallbackError extends Error {}

/**
 * Converges every biller outcome source — synchronous response, callback,
 * re-query or reconciliation — through one path:
 *
 * 1. lock the payment row and read the current version;
 * 2. refuse final states, durable `FAILED` rows and illegal transitions;
 * 3. apply the lifecycle transition(s) through the aggregate only;
 * 4. persist with a version/status guard;
 * 5. settle the hold, audit and enqueue the outbox event in the same
 *    transaction.
 */
export class BillerOutcomeHandler
  implements PaymentOutcomePort, BillerTimeoutRecorder
{
  constructor(
    private readonly transactions: PaymentOutcomeTransactionPort,
    private readonly settlement: BillerOutcomeSettlement,
    private readonly logger: BillerOutcomeLogger,
    private readonly clock: Clock,
  ) {}

  async handleOutcome(outcome: PaymentOutcome): Promise<void> {
    await this.applyBillerOutcome(outcome);
  }

  /**
   * Records an uncertain read timeout without settling the hold and enqueues
   * one processing notification event in the same transaction. The holder
   * keeps the reservation until a later confirmed or refused outcome resolves
   * the payment through `applyBillerOutcome`.
   */
  async recordTimeout(
    input: PaymentTimeoutInput,
  ): Promise<PaymentTimeoutResult> {
    const result = await this.transactions.run(async (tx) => {
      const payment = await tx.payments.findByIdForUpdate(input.paymentId);

      if (!payment) {
        return {
          paymentId: input.paymentId,
          reference: input.reference,
          disposition: 'REJECTED' as const,
          reason: 'NOT_FOUND' as const,
        };
      }

      const previousStatus = payment.status;
      const base = {
        paymentId: payment.id,
        reference: payment.reference,
        previousStatus,
        currentStatus: previousStatus,
        version: payment.version,
      };

      if (previousStatus === 'UNKNOWN') {
        return {
          ...base,
          disposition: 'IGNORED' as const,
          reason: 'ALREADY_UNKNOWN' as const,
        };
      }

      if (previousStatus !== 'SENT_TO_BILLER') {
        return {
          ...base,
          disposition: 'REJECTED' as const,
          reason: 'ILLEGAL_TRANSITION' as const,
        };
      }

      const transition = payment.apply(PaymentTrigger.BILLER_TIMEOUT, {
        actorId: SYSTEM_ACTOR,
        metadata: { source: 'SYNC' },
      });

      if (!transition.applied) {
        return {
          ...base,
          disposition: 'REJECTED' as const,
          reason: 'ILLEGAL_TRANSITION' as const,
        };
      }

      const saved = await tx.payments.save(payment, {
        version: base.version,
        status: previousStatus,
      });

      if (!saved) {
        return {
          ...base,
          disposition: 'REJECTED' as const,
          reason: 'VERSION_CONFLICT' as const,
        };
      }

      await tx.audit.record({
        action: 'payment.outcome.applied',
        entityType: 'payment',
        entityId: payment.id,
        actorId: null,
        actorType: 'SYSTEM',
        reason: null,
        correlationId: payment.id,
        details: {
          outcomeStatus: 'UNKNOWN',
          source: 'SYNC',
          previousStatus,
          currentStatus: payment.status,
          version: payment.version,
          appliedTransitions: 1,
          billerReference: payment.billerReference ?? null,
        },
      });

      await tx.outbox.enqueue(this.unknownEnvelope(payment), tx.transaction);

      return {
        ...base,
        disposition: 'APPLIED' as const,
        reason: 'UNKNOWN' as const,
        currentStatus: payment.status,
        version: payment.version,
      };
    });

    if (result.disposition === 'APPLIED') {
      this.logger.info('payment.timeout.recorded', { ...result });
    } else if (result.disposition === 'IGNORED') {
      this.logger.warn('payment.timeout.ignored', { ...result });
    } else {
      this.logger.error('payment.timeout.rejected', { ...result });
    }

    return result;
  }

  async applyBillerOutcome(
    outcome: PaymentOutcome,
  ): Promise<PaymentOutcomeResult> {
    return this.applyOutcome(outcome);
  }

  async applyBillerCallback(
    outcome: PaymentOutcome,
    callbackEvent: BillerCallbackEvent,
  ): Promise<PaymentOutcomeResult> {
    return this.applyOutcome(outcome, callbackEvent);
  }

  private async applyOutcome(
    outcome: PaymentOutcome,
    callbackEvent?: BillerCallbackEvent,
  ): Promise<PaymentOutcomeResult> {
    if (outcome.status === 'UNKNOWN') {
      return this.log({
        paymentId: outcome.paymentId,
        reference: outcome.reference,
        outcomeStatus: outcome.status,
        disposition: 'IGNORED',
        reason: 'STILL_PENDING',
      });
    }

    let result: PaymentOutcomeResult;

    try {
      result = await this.transactions.run(async (tx) => {
        const applied = await this.applyInTransaction(tx, outcome);
        if (
          callbackEvent !== undefined &&
          applied.disposition !== 'REJECTED' &&
          !(await tx.callbackEvents.claim(callbackEvent))
        ) {
          throw new DuplicateBillerCallbackError();
        }
        return applied;
      });
    } catch (error) {
      if (error instanceof DuplicateBillerCallbackError) {
        result = {
          paymentId: outcome.paymentId,
          reference: outcome.reference,
          outcomeStatus: outcome.status,
          disposition: 'IGNORED',
          reason: 'DUPLICATE',
        };
      } else if (isSettlementConflict(error)) {
        result = {
          paymentId: outcome.paymentId,
          reference: outcome.reference,
          outcomeStatus: outcome.status,
          disposition: 'REJECTED',
          reason: 'SETTLEMENT_CONFLICT',
        };
      } else {
        throw error;
      }
    }

    return this.log(result);
  }

  private async applyInTransaction(
    tx: PaymentOutcomeTransactionContext,
    outcome: PaymentOutcome,
  ): Promise<PaymentOutcomeResult> {
    const payment = await tx.payments.findByIdForUpdate(outcome.paymentId);

    if (!payment) {
      return {
        paymentId: outcome.paymentId,
        reference: outcome.reference,
        outcomeStatus: outcome.status,
        disposition: 'REJECTED',
        reason: 'NOT_FOUND',
      };
    }

    const previousStatus = payment.status;
    const base = {
      paymentId: payment.id,
      reference: payment.reference,
      outcomeStatus: outcome.status,
      previousStatus,
      currentStatus: previousStatus,
      version: payment.version,
    };

    if (isFinalStatus(previousStatus)) {
      return {
        ...base,
        disposition: 'IGNORED',
        reason: isDuplicateFinal(previousStatus, outcome.status)
          ? 'DUPLICATE'
          : 'FINAL_STATE',
      };
    }

    // A durable FAILED row is not a biller-outcome transition. Recovery from
    // it is a separate compensation flow outside this port.
    if (previousStatus === 'FAILED') {
      return {
        ...base,
        disposition: 'REJECTED',
        reason: 'ILLEGAL_TRANSITION',
      };
    }

    const trigger = triggerFor(previousStatus, outcome.status);
    if (!trigger) {
      return {
        ...base,
        disposition: 'REJECTED',
        reason: 'ILLEGAL_TRANSITION',
      };
    }

    const expected = {
      version: payment.version,
      status: previousStatus,
    };
    const billerReference = outcome.metadata?.billerReference;
    const failureDetails =
      outcome.status === 'FAILED'
        ? failureDetailsForCode(outcome.failureCode)
        : undefined;
    const transition = payment.apply(trigger, {
      ...(outcome.reason === undefined ? {} : { note: outcome.reason }),
      ...(outcome.status === 'FAILED'
        ? {
            failureReason:
              outcome.reason ?? failureDetails!.customerMessage,
            failureCode: failureDetails!.failureCode,
            ...(outcome.billerReasonCode === undefined
              ? {}
              : { billerFailureCode: outcome.billerReasonCode }),
          }
        : {}),
      ...(billerReference === undefined ? {} : { billerReference }),
      actorId: actorIdOf(outcome),
      metadata: transitionMetadata(outcome, failureDetails?.failureCode),
    });

    if (!transition.applied) {
      return {
        ...base,
        disposition: 'REJECTED',
        reason: 'ILLEGAL_TRANSITION',
      };
    }

    let appliedTransitions = 1;

    if (outcome.status === 'FAILED') {
      const released = payment.apply(PaymentTrigger.HOLD_RELEASED, {
        ...(outcome.reason === undefined ? {} : { note: outcome.reason }),
        actorId: actorIdOf(outcome),
        metadata: transitionMetadata(outcome, failureDetails?.failureCode),
      });

      if (!released.applied) {
        throw new Error(
          `Payment "${payment.id}" could not move from FAILED to REFUNDED inside its own transaction.`,
        );
      }

      appliedTransitions = 2;
    }

    const saved = await tx.payments.save(payment, expected);

    if (!saved) {
      return {
        ...base,
        disposition: 'REJECTED',
        reason: 'VERSION_CONFLICT',
      };
    }

    if (outcome.status === 'COMPLETED') {
      await this.settlement.captureHold(this.captureInput(payment, outcome), {
        transaction: tx.transaction,
      });
      await tx.outbox.enqueue(this.completedEnvelope(payment), tx.transaction);
    } else {
      await this.settlement.releaseHold(
        {
          paymentId: payment.id,
          actorId: actorIdOf(outcome),
          actorType: actorTypeOf(outcome),
          reason: outcome.reason?.trim() || 'Biller outcome failed',
          correlationId: payment.id,
        },
        { transaction: tx.transaction },
      );
      await tx.outbox.enqueue(
        this.failedEnvelope(payment, outcome),
        tx.transaction,
      );
    }

    await tx.audit.record({
      action: 'payment.outcome.applied',
      entityType: 'payment',
      entityId: payment.id,
      actorId: outcome.actorId?.trim() || null,
      actorType: actorTypeOf(outcome),
      reason: outcome.reason?.trim() || null,
      correlationId: payment.id,
      details: {
        outcomeStatus: outcome.status,
        source: outcome.source ?? 'SYNC',
        previousStatus,
        currentStatus: payment.status,
        version: payment.version,
        appliedTransitions,
        billerReference: payment.billerReference ?? null,
        reason: outcome.reason ?? null,
        ...(failureDetails === undefined
          ? {}
          : {
              failureCode: failureDetails.failureCode,
              billerReasonCode: outcome.billerReasonCode ?? null,
            }),
      },
    });

    return {
      ...base,
      disposition: 'APPLIED',
      reason: outcome.status === 'COMPLETED' ? 'COMPLETED' : 'REFUNDED',
      currentStatus: payment.status,
      version: payment.version,
      appliedTransitions,
    };
  }

  private captureInput(payment: Payment, outcome: PaymentOutcome) {
    const metadata = outcome.metadata;
    const agentWalletId = metadata?.agentWalletId ?? payment.agentWalletId;

    return {
      paymentId: payment.id,
      billAmount: metadata?.billAmount ?? payment.amount.toFixed(2),
      fee: metadata?.fee ?? payment.fee.toFixed(2),
      commission: metadata?.commission ?? payment.commission.toFixed(2),
      billerId: metadata?.billerId ?? payment.billerId,
      ...(agentWalletId === undefined ? {} : { agentWalletId }),
      actorId: actorIdOf(outcome),
      actorType: actorTypeOf(outcome),
      ...(outcome.reason?.trim() ? { reason: outcome.reason.trim() } : {}),
      correlationId: payment.id,
    };
  }

  private completedEnvelope(payment: Payment): Envelope<PaymentCompleted> {
    return {
      messageId: `payment-completed:${payment.id}`,
      type: 'payment.completed',
      version: 1,
      occurredAt: this.clock.now().toISOString(),
      payload: {
        paymentId: payment.id,
        reference: payment.reference,
        customerId: payment.customerId,
        total: payment.total.toFixed(2),
        ...(payment.billerReference === undefined
          ? {}
          : { billerReference: payment.billerReference }),
      },
    };
  }

  private unknownEnvelope(payment: Payment): Envelope<PaymentUnknown> {
    return {
      messageId: `payment-unknown:${payment.id}`,
      type: 'payment.unknown',
      version: 1,
      occurredAt: this.clock.now().toISOString(),
      payload: {
        paymentId: payment.id,
        reference: payment.reference,
        customerId: payment.customerId,
        total: payment.total.toFixed(2),
        reason: 'BILLER_TIMEOUT',
      },
    };
  }

  private failedEnvelope(
    payment: Payment,
    outcome: PaymentOutcome,
  ): Envelope<PaymentFailed> {
    const reason = payment.failureReason ?? outcome.reason;
    const failureCode = payment.failureCode ?? outcome.failureCode;

    return {
      messageId: `payment-failed:${payment.id}`,
      type: 'payment.failed',
      version: 1,
      occurredAt: this.clock.now().toISOString(),
      payload: {
        paymentId: payment.id,
        reference: payment.reference,
        customerId: payment.customerId,
        total: payment.total.toFixed(2),
        ...(reason === undefined || reason.trim() === ''
          ? {}
          : { reason: reason.trim() }),
        ...(failureCode === undefined || failureCode === null
          ? {}
          : { failureCode }),
        ...(payment.billerReference === undefined
          ? {}
          : { billerReference: payment.billerReference }),
      },
    };
  }

  private log(result: PaymentOutcomeResult): PaymentOutcomeResult {
    const context: Record<string, unknown> = { ...result };

    if (result.disposition === 'APPLIED') {
      this.logger.info('payment.outcome.applied', context);
    } else if (result.disposition === 'IGNORED') {
      this.logger.warn('payment.outcome.ignored', context);
    } else {
      this.logger.error('payment.outcome.rejected', context);
    }

    return result;
  }
}

function triggerFor(
  from: PaymentStatus,
  outcome: PaymentOutcomeStatus,
): PaymentTrigger | undefined {
  if (from === 'SENT_TO_BILLER') {
    if (outcome === 'COMPLETED') return PaymentTrigger.BILLER_CONFIRMED;
    if (outcome === 'FAILED') return PaymentTrigger.BILLER_REFUSED;
  }

  if (from === 'UNKNOWN') {
    if (outcome === 'COMPLETED') {
      return PaymentTrigger.BILLER_LATER_CONFIRMED;
    }
    if (outcome === 'FAILED') {
      return PaymentTrigger.BILLER_LATER_REFUSED_OR_NOT_FOUND;
    }
  }

  return undefined;
}

function isDuplicateFinal(
  status: PaymentStatus,
  outcome: PaymentOutcomeStatus,
): boolean {
  return (
    (status === 'COMPLETED' && outcome === 'COMPLETED') ||
    (status === 'REFUNDED' && outcome === 'FAILED')
  );
}

function actorIdOf(outcome: PaymentOutcome): string {
  const actorId = outcome.actorId?.trim();
  return actorId ? actorId : SYSTEM_ACTOR;
}

function actorTypeOf(outcome: PaymentOutcome): 'USER' | 'SYSTEM' {
  return outcome.actorId?.trim() ? 'USER' : 'SYSTEM';
}

/**
 * The allowlisted transition context stored on the history row. Settlement
 * amounts and raw biller payloads stay out of it: the payment row already
 * carries its money, and biller payloads are untrusted input.
 */
function transitionMetadata(
  outcome: PaymentOutcome,
  failureCode?: string,
): Readonly<Record<string, unknown>> {
  const metadata: Record<string, unknown> = {};

  if (outcome.source !== undefined) {
    metadata.source = outcome.source;
  }

  if (failureCode !== undefined) {
    metadata.failureCode = failureCode;
  }

  if (outcome.metadata?.billerReference !== undefined) {
    metadata.billerReference = outcome.metadata.billerReference;
  }

  return metadata;
}

function isSettlementConflict(error: unknown): boolean {
  return (
    error instanceof ConflictDomainError ||
    error instanceof DomainValidationError ||
    error instanceof EntityNotFoundError
  );
}
