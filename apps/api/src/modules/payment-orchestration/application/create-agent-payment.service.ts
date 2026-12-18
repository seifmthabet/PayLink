import type { Clock } from '@repo/shared-kernel';

import {
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import type { AgentCustomerAuthorizationPort } from '../../accounts/index.js';
import type { CatalogInputValidationPort } from '../../biller-catalog/index.js';
import type { BillerAdapterFactory } from '../../biller-integration/index.js';
import type { FeeCalculationService } from '../../fees/index.js';
import type { FraudAccountLimitPort } from '../../fraud/index.js';
import {
  computeRequestHash,
  type IdempotencyService,
  type PaymentCreationTransactionPort,
} from '../../payments/index.js';
import type {
  WalletHoldPort,
  WalletLedgerService,
  WalletView,
} from '../../wallets/index.js';
import type {
  AgentPaymentCreationHttpResponse,
  AgentPaymentCreationOutcome,
  CreateAgentPaymentInput,
  PaymentOutcomeApplier,
} from './payment-creation.types.js';
import { ExecutePaymentWorkflow } from './payment-workflow.js';
import type { PaymentRequeryScheduler } from './payment-requery.scheduler.js';

const AGENT_PAYMENT_CREATE_PATH = '/v1/agent/payments';

/**
 * Agent-initiated bill payment orchestrator (#58).
 *
 * Authorizes the authenticated active agent against the pre-associated active
 * customer, validates that the agent owns an `AGENT` wallet before any hold or
 * reservation, enforces paying-account limits (`singlePaymentLimit` +
 * `dailyLimit`), and reuses the shared payment workflow so commission is posted
 * exclusively on `COMPLETED`.
 */
export class CreateAgentPaymentService {
  private readonly workflow: ExecutePaymentWorkflow;

  constructor(
    private readonly authorization: AgentCustomerAuthorizationPort,
    catalog: CatalogInputValidationPort,
    adapters: Pick<BillerAdapterFactory, 'forCode'>,
    fees: FeeCalculationService,
    private readonly wallets: Pick<WalletLedgerService, 'getWallet'>,
    private readonly accountLimits: FraudAccountLimitPort,
    holds: WalletHoldPort,
    creationTransactions: PaymentCreationTransactionPort,
    outcomes: PaymentOutcomeApplier,
    requery: PaymentRequeryScheduler,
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
      requery,
      clock,
    );
  }

  async createPayment(
    actorId: string,
    input: CreateAgentPaymentInput,
    idempotencyKey: string,
  ): Promise<AgentPaymentCreationOutcome> {
    const requestHash = computeRequestHash({
      method: 'POST',
      path: AGENT_PAYMENT_CREATE_PATH,
      body: {
        customerId: input.customerId,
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
        const parties = await this.authorization.authorizeAgentPayment(
          actorId,
          input.customerId,
        );
        const agentWallet = await this.resolveAgentWallet(parties.agentId);

        return this.workflow.execute(input, idempotencyKey, requestHash, {
          path: AGENT_PAYMENT_CREATE_PATH,
          refusalStrategy: 'apply_failed',
          resolveParties: async ({ quoteCommission }) => ({
            actorId: parties.agentId,
            customerId: parties.customerId,
            payingAccountId: parties.agentId,
            payingWalletId: agentWallet.id,
            agentId: parties.agentId,
            agentWalletId: agentWallet.id,
            commission: quoteCommission,
          }),
          onBeforeCreateInTransaction: async (tx, payment) => {
            await this.accountLimits.reserve({
              accountId: parties.agentId,
              paymentId: payment.id,
              amount: payment.amount.toFixed(2),
              transaction: tx.transaction,
            });
          },
          onAfterTransitionInTransaction: async (tx, payment, service) => {
            await tx.audit?.record({
              action: 'payment.agent_initiated',
              entityType: 'payment',
              entityId: payment.id,
              actorId: parties.agentId,
              actorType: 'USER',
              reason: null,
              correlationId: payment.id,
              details: {
                reference: payment.reference,
                payingAccountId: parties.agentId,
                billerId: service.billerId,
                serviceId: service.serviceId,
                amount: payment.amount.toFixed(2),
                fee: payment.fee.toFixed(2),
                total: payment.total.toFixed(2),
              },
            });
          },
          formatCompletedBody: (payment, service, billerReference) => ({
            id: payment.id,
            reference: payment.reference,
            billerCode: service.billerCode,
            serviceCode: service.serviceCode,
            amount: payment.amount.toFixed(2),
            fee: payment.fee.toFixed(2),
            commission: payment.commission.toFixed(2),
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
            commission: '0.00',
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
            commission: '0.00',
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
      ...(response as AgentPaymentCreationHttpResponse),
      replayed,
    };
  }

  private async resolveAgentWallet(agentId: string): Promise<WalletView> {
    let wallet: WalletView;
    try {
      wallet = await this.wallets.getWallet(agentId);
    } catch (error) {
      if (
        error instanceof EntityNotFoundError &&
        error.code === 'WALLET_NOT_FOUND'
      ) {
        throw new EntityNotFoundError(
          'Agent wallet not found.',
          'AGENT_WALLET_NOT_FOUND',
        );
      }
      throw error;
    }

    if (wallet.walletType !== 'AGENT') {
      throw new DomainValidationError(
        'An AGENT wallet is required to initiate agent payments.',
        'AGENT_WALLET_REQUIRED',
      );
    }

    return wallet;
  }
}
