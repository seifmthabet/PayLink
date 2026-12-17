import type { PaymentOutcome } from '@repo/contracts';

import type { CatalogQueryPort } from '../../biller-catalog/index.js';
import type {
  BillerAdapterFactory,
  BillerStatusResult,
} from '../../biller-integration/index.js';
import {
  mapRefusalToFailure,
  type BillerOutcomeLogger,
  type PaymentQueryPort,
} from '../../payments/index.js';
import type { PaymentOutcomeApplier } from './payment-creation.types.js';
import {
  PAYMENT_REQUERY_ATTEMPTS,
  type PaymentRequeryJob,
  type PaymentRequeryResult,
} from './payment-requery.types.js';

const ACTOR_ID = 'system:payment-requery';

/**
 * Re-queries a timed-out payment through the existing adapter `queryStatus`
 * port and feeds only definitive biller answers into `BillerOutcomeHandler`.
 *
 * `TIMEOUT`, `NOT_FOUND` and `ACCEPTED_PENDING` are not definitive during the
 * re-query window: the payment stays `UNKNOWN` with its hold intact until
 * reconciliation or a later callback resolves it.
 */
export class PaymentRequeryService {
  constructor(
    private readonly payments: PaymentQueryPort,
    private readonly catalog: CatalogQueryPort,
    private readonly adapters: Pick<BillerAdapterFactory, 'forCode'>,
    private readonly outcomes: Pick<
      PaymentOutcomeApplier,
      'applyBillerOutcome'
    >,
    private readonly logger: BillerOutcomeLogger,
  ) {}

  async requery(job: PaymentRequeryJob): Promise<PaymentRequeryResult> {
    const base = {
      paymentId: job.paymentId,
      reference: job.reference,
      attempt: job.attempt,
    };

    if (job.attempt < 1 || job.attempt > PAYMENT_REQUERY_ATTEMPTS) {
      return { ...base, status: 'SKIPPED', reason: 'ATTEMPT_LIMIT' };
    }

    const payment = await this.payments.findByReference(job.reference, {
      role: 'support',
    });
    if (!payment) {
      this.logger.warn('payment.requery.skipped', {
        ...base,
        reason: 'NOT_FOUND',
      });
      return { ...base, status: 'SKIPPED', reason: 'NOT_FOUND' };
    }

    if (payment.status !== 'UNKNOWN') {
      return { ...base, status: 'SKIPPED', reason: 'NOT_UNKNOWN' };
    }

    const biller = await this.catalog.findBillerById(payment.billerId);
    if (!biller) {
      this.logger.error('payment.requery.skipped', {
        ...base,
        reason: 'BILLER_NOT_FOUND',
      });
      return { ...base, status: 'SKIPPED', reason: 'BILLER_NOT_FOUND' };
    }

    const adapter = this.adapters.forCode(biller.code);
    const result = await adapter.queryStatus(payment.reference);

    if (result.status === 'PAID') {
      return this.applyOutcome(base, {
        paymentId: payment.id,
        reference: payment.reference,
        status: 'COMPLETED',
        source: 'REQUERY',
        actorId: ACTOR_ID,
        metadata: { billerReference: result.billerReference },
      });
    }

    if (result.status === 'REFUSED') {
      const failure = mapRefusalToFailure(result.reasonCode);
      return this.applyOutcome(base, {
        paymentId: payment.id,
        reference: payment.reference,
        status: 'FAILED',
        reason: failure.customerMessage,
        failureCode: failure.failureCode,
        ...(result.billerReasonCode === undefined
          ? {}
          : { billerReasonCode: result.billerReasonCode }),
        source: 'REQUERY',
        actorId: ACTOR_ID,
      });
    }

    const reason = unresolvedReason(result);
    this.logger.warn('payment.requery.unresolved', { ...base, reason });
    return { ...base, status: 'UNRESOLVED', reason };
  }

  private async applyOutcome(
    base: Pick<PaymentRequeryResult, 'paymentId' | 'reference' | 'attempt'>,
    outcome: PaymentOutcome,
  ): Promise<PaymentRequeryResult> {
    const result = await this.outcomes.applyBillerOutcome(outcome);

    if (
      result.disposition === 'REJECTED' &&
      (result.reason === 'VERSION_CONFLICT' ||
        result.reason === 'SETTLEMENT_CONFLICT')
    ) {
      throw new Error(
        `Payment "${outcome.paymentId}" re-query outcome hit a version conflict (${result.reason}) and should be retried.`,
      );
    }

    const status = outcome.status === 'COMPLETED' ? 'COMPLETED' : 'FAILED';
    this.logger.info('payment.requery.resolved', {
      ...base,
      status,
      disposition: result.disposition,
      reason: result.reason,
    });
    return { ...base, status, reason: result.reason };
  }
}

function unresolvedReason(result: BillerStatusResult): string {
  switch (result.status) {
    case 'TIMEOUT':
      return 'BILLER_TIMEOUT';
    case 'NOT_FOUND':
      return 'BILLER_NOT_FOUND';
    case 'ACCEPTED_PENDING':
      return 'BILLER_PENDING';
    default:
      return 'UNRESOLVED';
  }
}
