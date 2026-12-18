import { randomUUID } from 'node:crypto';
import type { Clock } from '@repo/shared-kernel';
import { Money } from '@repo/shared-kernel';

import {
  DomainValidationError,
  EntityNotFoundError,
  ExternalGatewayError,
} from '../../../common/errors/domain.error.js';
import type {
  CatalogInputValidationPort,
  PayableServiceView,
} from '../../biller-catalog/index.js';
import type {
  BillerAdapter,
  BillerAdapterFactory,
} from '../../biller-integration/index.js';
import type { FeeCalculationService } from '../../fees/index.js';
import {
  mapRefusalToFailure,
  Payment,
  PaymentTrigger,
  type PaymentCreationTransactionContext,
  type PaymentCreationTransactionPort,
  type StoredResponse,
} from '../../payments/index.js';
import type { WalletHoldPort } from '../../wallets/index.js';
import type {
  CreatePaymentInput,
  PaymentOutcomeApplier,
  PaymentRefusalPayment,
} from './payment-creation.types.js';
import type { PaymentRequeryScheduler } from './payment-requery.scheduler.js';

export interface ResolvedPaymentPartyContext {
  readonly actorId: string;
  readonly customerId: string;
  readonly payingAccountId: string;
  readonly payingWalletId: string;
  readonly agentId?: string;
  readonly agentWalletId?: string;
  readonly commission: Money;
}

export interface PaymentWorkflowStrategy {
  readonly path: string;
  readonly refusalStrategy: 'unsupported' | 'apply_failed';
  resolveParties(input: {
    readonly billAmount: Money;
    readonly fee: Money;
    readonly quoteCommission: Money;
  }): Promise<ResolvedPaymentPartyContext>;
  onBeforeCreateInTransaction?(
    tx: PaymentCreationTransactionContext,
    payment: Payment,
  ): Promise<void>;
  onAfterTransitionInTransaction?(
    tx: PaymentCreationTransactionContext,
    payment: Payment,
    service: PayableServiceView,
  ): Promise<void>;
  formatCompletedBody(
    payment: Payment,
    service: PayableServiceView,
    billerReference: string,
  ): Record<string, unknown>;
  formatPendingBody(
    payment: Payment,
    service: PayableServiceView,
    status: 'UNKNOWN' | 'SENT_TO_BILLER',
  ): Record<string, unknown>;
  formatRefusalBody(
    payment: Payment,
    service: PayableServiceView,
    refusal: {
      readonly status: PaymentRefusalPayment['status'];
      readonly failureCode: PaymentRefusalPayment['failureCode'];
      readonly failureReason: string;
    },
  ): PaymentRefusalPayment;
}

/**
 * Shared payment creation workflow reused by both customer (`POST /v1/payments`)
 * and agent (`POST /v1/agent/payments`) flows so catalog validation, quoting,
 * fee calculation, transaction/hold creation, biller dispatch, and outcome
 * convergence exist in exactly one place.
 */
export class ExecutePaymentWorkflow {
  constructor(
    private readonly catalog: CatalogInputValidationPort,
    private readonly adapters: Pick<BillerAdapterFactory, 'forCode'>,
    private readonly fees: FeeCalculationService,
    private readonly holds: WalletHoldPort,
    private readonly creationTransactions: PaymentCreationTransactionPort,
    private readonly outcomes: PaymentOutcomeApplier,
    private readonly requery: PaymentRequeryScheduler,
    private readonly clock: Clock,
  ) {}

  async execute(
    input: CreatePaymentInput,
    idempotencyKey: string,
    requestHash: string,
    strategy: PaymentWorkflowStrategy,
  ): Promise<StoredResponse> {
    const service = await this.catalog.validateInputsByCode(
      input.billerCode,
      input.serviceCode,
      input.customerInputs,
    );
    const adapter = this.adapters.forCode(service.billerCode);
    const { amount: billAmount, billRef } = await this.resolveAmount(
      service,
      adapter,
      input,
    );
    this.assertWithinCatalogLimits(service, billAmount);

    const feeQuote = await this.fees.calculate({
      billerId: service.billerId,
      category: service.category,
      amount: billAmount,
    });
    const fee = feeQuote.effectiveFee;
    const parties = await strategy.resolveParties({
      billAmount,
      fee,
      quoteCommission: feeQuote.commission,
    });
    const total = billAmount.add(fee).round(2);

    const payment = Payment.create(
      {
        id: randomUUID(),
        reference: generatePaymentReference(),
        customerId: parties.customerId,
        payingAccountId: parties.payingAccountId,
        payingWalletId: parties.payingWalletId,
        ...(parties.agentId === undefined
          ? {}
          : { agentId: parties.agentId }),
        ...(parties.agentWalletId === undefined
          ? {}
          : { agentWalletId: parties.agentWalletId }),
        billerId: service.billerId,
        serviceId: service.serviceId,
        amount: billAmount,
        fee,
        commission: parties.commission,
        total,
      },
      this.clock,
    );

    const pendingBody = strategy.formatPendingBody(payment, service, 'UNKNOWN');

    await this.creationTransactions.run(async (tx) => {
      await strategy.onBeforeCreateInTransaction?.(tx, payment);

      await tx.payments.create(payment);

      await this.holds.holdFunds(
        {
          paymentId: payment.id,
          walletId: parties.payingWalletId,
          amount: payment.total.toFixed(2),
          actorId: parties.actorId,
          actorType: 'USER',
          correlationId: payment.id,
        },
        { transaction: tx.transaction },
      );

      await this.transitionAndSave(
        tx,
        payment,
        PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE,
        0,
        'INITIATED',
        'FUNDS_HELD',
      );
      await this.transitionAndSave(
        tx,
        payment,
        PaymentTrigger.REQUEST_SENT_TO_BILLER,
        1,
        'FUNDS_HELD',
        'SENT_TO_BILLER',
      );

      await strategy.onAfterTransitionInTransaction?.(tx, payment, service);

      await tx.idempotency.savePendingResponse({
        userId: parties.actorId,
        key: idempotencyKey,
        requestHash,
        response: {
          status: 202,
          body: pendingBody,
        },
        now: this.clock.now(),
      });
    });

    const result = await adapter.pay({
      reference: payment.reference,
      inputs: { ...input.customerInputs },
      amount: payment.amount,
      ...(billRef ? { billRef } : {}),
    });

    if (result.status === 'TIMEOUT') {
      const timeout = await this.outcomes.recordTimeout({
        paymentId: payment.id,
        reference: payment.reference,
      });

      if (
        (timeout.disposition !== 'APPLIED' &&
          timeout.disposition !== 'IGNORED') ||
        timeout.currentStatus !== 'UNKNOWN'
      ) {
        throw new Error(
          `Payment "${payment.id}" timeout was not recorded as UNKNOWN (${timeout.disposition}:${timeout.reason}).`,
        );
      }

      if (timeout.disposition === 'APPLIED') {
        await this.requery.schedule({
          id: payment.id,
          reference: payment.reference,
        });
      }

      return {
        status: 202,
        body: pendingBody,
      };
    }

    if (result.status === 'ACCEPTED_PENDING') {
      return {
        status: 202,
        body: strategy.formatPendingBody(payment, service, 'SENT_TO_BILLER'),
      };
    }

    if (
      result.status === 'REFUSED' &&
      strategy.refusalStrategy === 'apply_failed'
    ) {
      const failure = mapRefusalToFailure(result.reasonCode);
      const failed = await this.outcomes.applyBillerOutcome({
        paymentId: payment.id,
        reference: payment.reference,
        status: 'FAILED',
        source: 'SYNC',
        reason: failure.customerMessage,
        failureCode: failure.failureCode,
        ...(result.billerReasonCode === undefined
          ? {}
          : { billerReasonCode: result.billerReasonCode }),
      });

      if (
        (failed.disposition !== 'APPLIED' &&
          failed.disposition !== 'IGNORED') ||
        failed.currentStatus !== 'REFUNDED'
      ) {
        throw new Error(
          `Payment "${payment.id}" refusal was not applied (${failed.disposition}:${failed.reason}).`,
        );
      }

      return {
        status: 422,
        body: {
          code: failure.failureCode,
          message: failure.customerMessage,
          timestamp: this.clock.now().toISOString(),
          payment: strategy.formatRefusalBody(payment, service, {
            status: failed.currentStatus,
            failureCode: failure.failureCode,
            failureReason: failure.customerMessage,
          }),
        },
      };
    }

    if (result.status !== 'PAID') {
      throw new ExternalGatewayError(
        'The biller returned a payment result that is not supported yet.',
        'PAYMENT_RESULT_UNSUPPORTED',
        { status: result.status },
      );
    }

    const outcome = await this.outcomes.applyBillerOutcome({
      paymentId: payment.id,
      reference: payment.reference,
      status: 'COMPLETED',
      source: 'SYNC',
      metadata: { billerReference: result.billerReference },
    });

    if (
      outcome.disposition !== 'APPLIED' ||
      outcome.currentStatus !== 'COMPLETED'
    ) {
      throw new Error(
        `Payment "${payment.id}" outcome was not applied (${outcome.disposition}:${outcome.reason}).`,
      );
    }

    return {
      status: 200,
      body: strategy.formatCompletedBody(
        payment,
        service,
        result.billerReference,
      ),
    };
  }

  private async transitionAndSave(
    tx: PaymentCreationTransactionContext,
    payment: Payment,
    trigger: PaymentTrigger,
    expectedVersion: number,
    expectedStatus: 'INITIATED' | 'FUNDS_HELD',
    targetStatus: 'FUNDS_HELD' | 'SENT_TO_BILLER',
  ): Promise<void> {
    const applied = payment.apply(trigger);
    if (!applied.applied) {
      throw new Error(
        `Payment "${payment.id}" could not move from ${expectedStatus} to ${targetStatus}.`,
      );
    }
    const saved = await tx.payments.save(payment, {
      version: expectedVersion,
      status: expectedStatus,
    });
    if (!saved) {
      throw new Error(
        `Payment "${payment.id}" could not be saved as ${targetStatus}.`,
      );
    }
  }

  /**
   * Open-amount services use the customer-chosen amount (no biller inquiry).
   * Fixed-amount services requote the biller and reject a client amount.
   */
  private async resolveAmount(
    service: PayableServiceView,
    adapter: BillerAdapter,
    input: CreatePaymentInput,
  ): Promise<{ amount: Money; billRef?: string }> {
    if (service.amountMode === 'open') {
      return { amount: this.validateOpenAmount(service, input.amount) };
    }

    if (input.amount !== undefined) {
      throw new DomainValidationError(
        'Amount must be omitted when the service uses a fixed amount.',
        'PAYMENT_AMOUNT_NOT_ALLOWED',
        { field: 'amount' },
      );
    }

    const bill = await this.requote(adapter, input.customerInputs);
    const billRef = bill.billRef?.trim();
    return {
      amount: bill.amountDue,
      ...(billRef ? { billRef } : {}),
    };
  }

  private validateOpenAmount(
    service: PayableServiceView,
    rawAmount: string | undefined,
  ): Money {
    if (rawAmount === undefined || rawAmount.trim() === '') {
      throw new DomainValidationError(
        'An amount is required for this service.',
        'PAYMENT_AMOUNT_REQUIRED',
        { field: 'amount' },
      );
    }

    let amount: Money;
    try {
      amount = new Money(rawAmount.trim(), 'EGP');
    } catch {
      throw new DomainValidationError(
        'Enter a positive amount with at most two decimal places.',
        'PAYMENT_AMOUNT_INVALID',
        { field: 'amount' },
      );
    }

    if (
      amount.isZero() ||
      amount.isNegative() ||
      !amount.equals(amount.round(2))
    ) {
      throw new DomainValidationError(
        'Enter a positive amount with at most two decimal places.',
        'PAYMENT_AMOUNT_INVALID',
        { field: 'amount' },
      );
    }

    return amount.round(2);
  }

  private async requote(
    adapter: BillerAdapter,
    customerInputs: Readonly<Record<string, string>>,
  ) {
    const bill = await adapter.inquire({ inputs: { ...customerInputs } });

    if (bill.status === 'FOUND') {
      return bill;
    }
    if (bill.status === 'NOT_FOUND') {
      throw new EntityNotFoundError(
        'No bill was found for the supplied details.',
        'PAYMENT_BILL_NOT_FOUND',
      );
    }
    if (bill.status === 'NOT_SUPPORTED') {
      throw new DomainValidationError(
        'This biller does not support bill inquiry.',
        'PAYMENT_BILL_INQUIRY_NOT_SUPPORTED',
      );
    }
    throw new ExternalGatewayError(
      'The biller is temporarily unavailable. Please try again later.',
      'PAYMENT_BILLER_UNAVAILABLE',
    );
  }

  private assertWithinCatalogLimits(
    service: PayableServiceView,
    amount: Money,
  ): void {
    const minimum = new Money(service.minAmount, amount.currency);
    const maximum = new Money(service.maxAmount, amount.currency);
    if (amount.isLessThan(minimum) || amount.isGreaterThan(maximum)) {
      throw new DomainValidationError(
        'The bill amount is outside the allowed range for this service.',
        'PAYMENT_AMOUNT_OUT_OF_RANGE',
        {
          minAmount: service.minAmount,
          maxAmount: service.maxAmount,
        },
      );
    }
  }
}

function generatePaymentReference(): string {
  return `PAY-${randomUUID().toUpperCase()}`;
}
