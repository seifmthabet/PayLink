import type { Clock } from '@repo/shared-kernel';
import { Money } from '@repo/shared-kernel';

import type { CatalogInputValidationPort } from '../../biller-catalog/index.js';
import type { BillerAdapterFactory } from '../../biller-integration/index.js';
import type { FeeCalculationService } from '../../fees/index.js';
import {
  computeRequestHash,
  type IdempotencyService,
  type PaymentCreationTransactionPort,
} from '../../payments/index.js';
import type { WalletHoldPort, WalletLedgerService } from '../../wallets/index.js';
import type {
  CreatePaymentInput,
  PaymentCreationHttpResponse,
  PaymentOutcomeApplier,
} from './payment-creation.types.js';
import { ExecutePaymentWorkflow } from './payment-workflow.js';
import type { PaymentRequeryScheduler } from './payment-requery.scheduler.js';

const PAYMENT_CREATE_PATH = '/v1/payments';

/**
 * Customer-initiated payment happy-path orchestrator (#56, #57).
 */
export class CreatePaymentService {
  private readonly workflow: ExecutePaymentWorkflow;

  constructor(
    catalog: CatalogInputValidationPort,
    adapters: Pick<BillerAdapterFactory, 'forCode'>,
    fees: FeeCalculationService,
    private readonly wallets: Pick<WalletLedgerService, 'getWallet'>,
    private readonly holds: WalletHoldPort,
    private readonly creationTransactions: PaymentCreationTransactionPort,
    private readonly outcomes: PaymentOutcomeApplier,
    private readonly requery: PaymentRequeryScheduler,
    private readonly idempotency: IdempotencyService,
    clock: Clock,
  ) {
    this.workflow = new ExecutePaymentWorkflow(
      catalog,
      adapters,
      fees,
      holds,
      creationTransactions,
      outcomes,
      clock,
    );
  }

  async createPayment(
    actorId: string,
    input: CreatePaymentInput,
    idempotencyKey: string,
  ): Promise<PaymentCreationHttpResponse> {
    const requestHash = computeRequestHash({
      method: 'POST',
      path: PAYMENT_CREATE_PATH,
      body: {
        billerCode: input.billerCode,
        serviceCode: input.serviceCode,
        customerInputs: input.customerInputs,
      },
    });
    const stored = await this.idempotency.run({
      userId: actorId,
      key: idempotencyKey,
      requestHash,
      handler: () =>
        this.workflow.execute(input, idempotencyKey, requestHash, {
          path: PAYMENT_CREATE_PATH,
          refusalStrategy: 'unsupported',
          resolveParties: async ({ billAmount }) => {
            const wallet = await this.wallets.getWallet(actorId);
            return {
              actorId,
              customerId: actorId,
              payingAccountId: actorId,
              payingWalletId: wallet.id,
              commission: new Money('0.00', billAmount.currency),
            };
          },
          formatCompletedBody: (payment, service, billerReference) => ({
            id: payment.id,
            reference: payment.reference,
            billerCode: service.billerCode,
            serviceCode: service.serviceCode,
            amount: payment.amount.toFixed(2),
            fee: payment.fee.toFixed(2),
            total: payment.total.toFixed(2),
            currency: payment.amount.currency,
            status: 'COMPLETED',
            billerReference,
          }),
          formatPendingBody: (payment, service) => ({
            id: payment.id,
            reference: payment.reference,
            billerCode: service.billerCode,
            serviceCode: service.serviceCode,
            amount: payment.amount.toFixed(2),
            fee: payment.fee.toFixed(2),
            total: payment.total.toFixed(2),
            currency: payment.amount.currency,
            status: 'UNKNOWN',
            billerReference: null,
          }),
        }),
    });

    return stored as PaymentCreationHttpResponse;
  }

  private async execute(
    actorId: string,
    input: CreatePaymentInput,
    idempotencyKey: string,
    requestHash: string,
  ): Promise<StoredResponse> {
    const service = await this.catalog.validateInputsByCode(
      input.billerCode,
      input.serviceCode,
      input.customerInputs,
    );
    const adapter = this.adapters.forCode(service.billerCode);
    const bill = await this.requote(adapter, input.customerInputs);
    const billAmount = bill.amountDue;
    this.assertWithinCatalogLimits(service, billAmount);

    const feeQuote = await this.fees.calculate({
      billerId: service.billerId,
      category: service.category,
      amount: billAmount,
    });
    const fee = feeQuote.effectiveFee;
    const commission = new Money('0.00', billAmount.currency);
    const total = billAmount.add(fee).round(2);

    const wallet = await this.wallets.getWallet(actorId);
    const payment = Payment.create(
      {
        id: randomUUID(),
        reference: generatePaymentReference(),
        customerId: actorId,
        billerId: service.billerId,
        serviceId: service.serviceId,
        amount: billAmount,
        fee,
        commission,
        total,
      },
      this.clock,
    );

    await this.creationTransactions.run(async (tx) => {
      await tx.payments.create(payment);

      await this.holds.holdFunds(
        {
          paymentId: payment.id,
          walletId: wallet.id,
          amount: payment.total.toFixed(2),
          actorId,
          actorType: 'USER',
          correlationId: payment.id,
        },
        { transaction: tx.transaction },
      );

      const held = payment.apply(
        PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE,
      );
      if (!held.applied) {
        throw new Error(
          `Payment "${payment.id}" could not move from INITIATED to FUNDS_HELD.`,
        );
      }
      const savedHeld = await tx.payments.save(payment, {
        version: 0,
        status: 'INITIATED',
      });
      if (!savedHeld) {
        throw new Error(
          `Payment "${payment.id}" could not be saved as FUNDS_HELD.`,
        );
      }

      const sent = payment.apply(PaymentTrigger.REQUEST_SENT_TO_BILLER);
      if (!sent.applied) {
        throw new Error(
          `Payment "${payment.id}" could not move from FUNDS_HELD to SENT_TO_BILLER.`,
        );
      }
      const savedSent = await tx.payments.save(payment, {
        version: 1,
        status: 'FUNDS_HELD',
      });
      if (!savedSent) {
        throw new Error(
          `Payment "${payment.id}" could not be saved as SENT_TO_BILLER.`,
        );
      }

      await tx.idempotency.savePendingResponse({
        userId: actorId,
        key: idempotencyKey,
        requestHash,
        response: {
          status: 202,
          body: this.pendingResponse(payment, service),
        },
        now: this.clock.now(),
      });
    });

    const billRef = bill.billRef?.trim();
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
        body: this.pendingResponse(payment, service),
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

    const body: PaymentCreationResult = {
      id: payment.id,
      reference: payment.reference,
      billerCode: service.billerCode,
      serviceCode: service.serviceCode,
      amount: payment.amount.toFixed(2),
      fee: payment.fee.toFixed(2),
      total: payment.total.toFixed(2),
      currency: payment.amount.currency,
      status: 'COMPLETED',
      billerReference: result.billerReference,
    };

    return { status: 200, body };
  }

  private pendingResponse(
    payment: Payment,
    service: PayableServiceView,
  ): PaymentCreationResult {
    return {
      id: payment.id,
      reference: payment.reference,
      billerCode: service.billerCode,
      serviceCode: service.serviceCode,
      amount: payment.amount.toFixed(2),
      fee: payment.fee.toFixed(2),
      total: payment.total.toFixed(2),
      currency: payment.amount.currency,
      status: 'UNKNOWN',
      billerReference: null,
    };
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
