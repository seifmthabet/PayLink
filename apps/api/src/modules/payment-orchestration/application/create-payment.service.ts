import type { Clock } from '@repo/shared-kernel';
import { Money } from '@repo/shared-kernel';

import type { CatalogInputValidationPort } from '../../biller-catalog/index.js';
import type { BillerAdapterFactory } from '../../biller-integration/index.js';
import type { FeeCalculationService } from '../../fees/index.js';
import type {
  FraudAccountLimitPort,
  FraudPaymentEligibilityPort,
} from '../../fraud/index.js';
import {
  computeRequestHash,
  type IdempotencyService,
  type PaymentCreationTransactionPort,
} from '../../payments/index.js';
import type {
  WalletHoldPort,
  WalletLedgerService,
} from '../../wallets/index.js';
import type {
  CreatePaymentInput,
  PaymentCreationHttpResponse,
  PaymentCreationOutcome,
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
    holds: WalletHoldPort,
    creationTransactions: PaymentCreationTransactionPort,
    outcomes: PaymentOutcomeApplier,
    requery: PaymentRequeryScheduler,
    private readonly idempotency: IdempotencyService,
    private readonly fraudEligibility: FraudPaymentEligibilityPort,
    private readonly fraudLimits: FraudAccountLimitPort,
    clock: Clock,
  ) {
    this.workflow = new ExecutePaymentWorkflow(
      catalog,
      adapters,
      fees,
      holds,
      creationTransactions,
      outcomes,
      requery,
      clock,
    );
  }

  async createPayment(
    actorId: string,
    input: CreatePaymentInput,
    idempotencyKey: string,
  ): Promise<PaymentCreationOutcome> {
    const requestHash = computeRequestHash({
      method: 'POST',
      path: PAYMENT_CREATE_PATH,
      body: {
        billerCode: input.billerCode,
        serviceCode: input.serviceCode,
        customerInputs: input.customerInputs,
        ...(input.amount === undefined ? {} : { amount: input.amount }),
      },
    });
    const { response, replayed } = await this.idempotency.runTracked({
      userId: actorId,
      key: idempotencyKey,
      requestHash,
      handler: async () => {
        await this.fraudEligibility.evaluatePaymentAttempt(
          actorId,
          idempotencyKey,
        );
        return this.workflow.execute(input, idempotencyKey, requestHash, {
          path: PAYMENT_CREATE_PATH,
          refusalStrategy: 'apply_failed',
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
          onBeforeCreateInTransaction: async (tx, payment) => {
            await this.fraudLimits.reserve({
              accountId: actorId,
              paymentId: payment.id,
              amount: payment.total.toFixed(2),
              transaction: tx.transaction,
            });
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
          formatPendingBody: (payment, service, status) => ({
            id: payment.id,
            reference: payment.reference,
            billerCode: service.billerCode,
            serviceCode: service.serviceCode,
            amount: payment.amount.toFixed(2),
            fee: payment.fee.toFixed(2),
            total: payment.total.toFixed(2),
            currency: payment.amount.currency,
            status,
            billerReference: null,
          }),
          formatRefusalBody: (payment, service, refusal) => ({
            id: payment.id,
            reference: payment.reference,
            billerCode: service.billerCode,
            serviceCode: service.serviceCode,
            amount: payment.amount.toFixed(2),
            fee: payment.fee.toFixed(2),
            total: payment.total.toFixed(2),
            currency: payment.amount.currency,
            status: refusal.status,
            failureCode: refusal.failureCode,
            failureReason: refusal.failureReason,
            billerReference: null,
          }),
        });
      },
    });

    return {
      ...(response as PaymentCreationHttpResponse),
      replayed,
    };
  }
}
