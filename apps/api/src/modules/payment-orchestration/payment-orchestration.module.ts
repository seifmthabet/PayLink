import { Module } from '@nestjs/common';
import type { JobScheduler } from '@repo/contracts';
import { SystemClock, type Clock } from '@repo/shared-kernel';

import {
  AGENT_CUSTOMER_AUTHORIZATION_PORT,
  AccountsModule,
  type AgentCustomerAuthorizationPort,
} from '../accounts/index.js';
import {
  paymentRequeryConfig,
  type PaymentRequeryConfig,
} from '../../config/index.js';
import {
  JOB_SCHEDULER,
  MESSAGE_CONSUMER,
  type MessageConsumer,
} from '../../messaging/index.js';
import {
  BillerCatalogModule,
  CATALOG_INPUT_VALIDATION_PORT,
  CATALOG_QUERY_PORT,
  type CatalogInputValidationPort,
  type CatalogQueryPort,
} from '../biller-catalog/index.js';
import {
  BILLER_ADAPTER_FACTORY,
  BillerIntegrationModule,
  type BillerAdapterFactory,
} from '../biller-integration/index.js';
import { FeeCalculationService, FeesModule } from '../fees/index.js';
import {
  FRAUD_ACCOUNT_LIMIT_PORT,
  FRAUD_PAYMENT_ELIGIBILITY_PORT,
  FraudModule,
  type FraudAccountLimitPort,
  type FraudPaymentEligibilityPort,
} from '../fraud/index.js';
import {
  BILLER_OUTCOME_LOGGER,
  IdempotencyService,
  PAYMENT_CREATION_TRANSACTION_PORT,
  PAYMENT_OUTCOME_HANDLER,
  PAYMENT_QUERY_PORT,
  PaymentsModule,
  type BillerOutcomeLogger,
  type PaymentCreationTransactionPort,
  type PaymentQueryPort,
} from '../payments/index.js';
import {
  WALLET_HOLD_PORT,
  WalletLedgerService,
  WalletsModule,
  type WalletHoldPort,
} from '../wallets/index.js';
import { AgentPaymentCreationController } from './api/agent-payment-creation.controller.js';
import { PaymentCreationController } from './api/payment-creation.controller.js';
import { CreateAgentPaymentService } from './application/create-agent-payment.service.js';
import { CreatePaymentService } from './application/create-payment.service.js';
import type { PaymentOutcomeApplier } from './application/payment-creation.types.js';
import { PaymentRequeryScheduler } from './application/payment-requery.scheduler.js';
import { PaymentRequeryService } from './application/payment-requery.service.js';
import { PaymentRequeryConsumer } from './infrastructure/payment-requery.consumer.js';

const PAYMENT_ORCHESTRATION_CLOCK = Symbol('PAYMENT_ORCHESTRATION_CLOCK');

@Module({
  imports: [
    AccountsModule,
    FraudModule,
    PaymentsModule,
    WalletsModule,
    BillerCatalogModule,
    FeesModule,
    BillerIntegrationModule,
  ],
  controllers: [PaymentCreationController, AgentPaymentCreationController],
  providers: [
    {
      provide: PAYMENT_ORCHESTRATION_CLOCK,
      useValue: new SystemClock(),
    },
    {
      provide: PaymentRequeryScheduler,
      useFactory: (
        scheduler: JobScheduler,
        clock: Clock,
        config: PaymentRequeryConfig,
        logger: BillerOutcomeLogger,
      ): PaymentRequeryScheduler =>
        new PaymentRequeryScheduler(scheduler, clock, config.delaysMs, logger),
      inject: [
        JOB_SCHEDULER,
        PAYMENT_ORCHESTRATION_CLOCK,
        paymentRequeryConfig.KEY,
        BILLER_OUTCOME_LOGGER,
      ],
    },
    {
      provide: PaymentRequeryService,
      useFactory: (
        payments: PaymentQueryPort,
        catalog: CatalogQueryPort,
        adapters: BillerAdapterFactory,
        outcomes: PaymentOutcomeApplier,
        logger: BillerOutcomeLogger,
      ): PaymentRequeryService =>
        new PaymentRequeryService(
          payments,
          catalog,
          adapters,
          outcomes,
          logger,
        ),
      inject: [
        PAYMENT_QUERY_PORT,
        CATALOG_QUERY_PORT,
        BILLER_ADAPTER_FACTORY,
        PAYMENT_OUTCOME_HANDLER,
        BILLER_OUTCOME_LOGGER,
      ],
    },
    {
      provide: PaymentRequeryConsumer,
      useFactory: (
        consumer: MessageConsumer,
        requery: PaymentRequeryService,
      ): PaymentRequeryConsumer =>
        new PaymentRequeryConsumer(consumer, requery),
      inject: [MESSAGE_CONSUMER, PaymentRequeryService],
    },
    {
      provide: CreatePaymentService,
      useFactory: (
        catalog: CatalogInputValidationPort,
        adapters: BillerAdapterFactory,
        fees: FeeCalculationService,
        wallets: WalletLedgerService,
        holds: WalletHoldPort,
        creationTransactions: PaymentCreationTransactionPort,
        outcomes: PaymentOutcomeApplier,
        requery: PaymentRequeryScheduler,
        idempotency: IdempotencyService,
        fraudEligibility: FraudPaymentEligibilityPort,
        fraudLimits: FraudAccountLimitPort,
        clock: Clock,
      ): CreatePaymentService =>
        new CreatePaymentService(
          catalog,
          adapters,
          fees,
          wallets,
          holds,
          creationTransactions,
          outcomes,
          requery,
          idempotency,
          fraudEligibility,
          fraudLimits,
          clock,
        ),
      inject: [
        CATALOG_INPUT_VALIDATION_PORT,
        BILLER_ADAPTER_FACTORY,
        FeeCalculationService,
        WalletLedgerService,
        WALLET_HOLD_PORT,
        PAYMENT_CREATION_TRANSACTION_PORT,
        PAYMENT_OUTCOME_HANDLER,
        PaymentRequeryScheduler,
        IdempotencyService,
        FRAUD_PAYMENT_ELIGIBILITY_PORT,
        FRAUD_ACCOUNT_LIMIT_PORT,
        PAYMENT_ORCHESTRATION_CLOCK,
      ],
    },
    {
      provide: CreateAgentPaymentService,
      useFactory: (
        authorization: AgentCustomerAuthorizationPort,
        catalog: CatalogInputValidationPort,
        adapters: BillerAdapterFactory,
        fees: FeeCalculationService,
        wallets: WalletLedgerService,
        accountLimits: FraudAccountLimitPort,
        holds: WalletHoldPort,
        creationTransactions: PaymentCreationTransactionPort,
        outcomes: PaymentOutcomeApplier,
        requery: PaymentRequeryScheduler,
        idempotency: IdempotencyService,
        clock: Clock,
      ): CreateAgentPaymentService =>
        new CreateAgentPaymentService(
          authorization,
          catalog,
          adapters,
          fees,
          wallets,
          accountLimits,
          holds,
          creationTransactions,
          outcomes,
          requery,
          idempotency,
          clock,
        ),
      inject: [
        AGENT_CUSTOMER_AUTHORIZATION_PORT,
        CATALOG_INPUT_VALIDATION_PORT,
        BILLER_ADAPTER_FACTORY,
        FeeCalculationService,
        WalletLedgerService,
        FRAUD_ACCOUNT_LIMIT_PORT,
        WALLET_HOLD_PORT,
        PAYMENT_CREATION_TRANSACTION_PORT,
        PAYMENT_OUTCOME_HANDLER,
        PaymentRequeryScheduler,
        IdempotencyService,
        PAYMENT_ORCHESTRATION_CLOCK,
      ],
    },
  ],
})
export class PaymentOrchestrationModule {}
