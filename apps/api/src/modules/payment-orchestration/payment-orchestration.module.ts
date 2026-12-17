import { Module } from '@nestjs/common';
import { SystemClock, type Clock } from '@repo/shared-kernel';

import {
  AGENT_CUSTOMER_AUTHORIZATION_PORT,
  AccountsModule,
  type AgentCustomerAuthorizationPort,
} from '../accounts/index.js';
import {
  BillerCatalogModule,
  CATALOG_INPUT_VALIDATION_PORT,
  type CatalogInputValidationPort,
} from '../biller-catalog/index.js';
import {
  BILLER_ADAPTER_FACTORY,
  BillerIntegrationModule,
  type BillerAdapterFactory,
} from '../biller-integration/index.js';
import { FeeCalculationService, FeesModule } from '../fees/index.js';
import {
  FRAUD_ACCOUNT_LIMIT_PORT,
  FraudModule,
  type FraudAccountLimitPort,
} from '../fraud/index.js';
import {
  IdempotencyService,
  PAYMENT_CREATION_TRANSACTION_PORT,
  PAYMENT_OUTCOME_HANDLER,
  PaymentsModule,
  type PaymentCreationTransactionPort,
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
      provide: CreatePaymentService,
      useFactory: (
        catalog: CatalogInputValidationPort,
        adapters: BillerAdapterFactory,
        fees: FeeCalculationService,
        wallets: WalletLedgerService,
        holds: WalletHoldPort,
        creationTransactions: PaymentCreationTransactionPort,
        outcomes: PaymentOutcomeApplier,
        idempotency: IdempotencyService,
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
          idempotency,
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
        IdempotencyService,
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
        IdempotencyService,
        PAYMENT_ORCHESTRATION_CLOCK,
      ],
    },
  ],
})
export class PaymentOrchestrationModule {}
