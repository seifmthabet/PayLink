import { Module } from '@nestjs/common';
import { SystemClock, type Clock } from '@repo/shared-kernel';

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
  IdempotencyService,
  PAYMENT_CREATION_TRANSACTION_PORT,
  PAYMENT_OUTCOME_HANDLER,
  PaymentsModule,
  type PaymentCreationTransactionPort,
} from '../payments/index.js';
import {
  FraudModule,
  FRAUD_ACCOUNT_LIMIT_PORT,
  FRAUD_PAYMENT_ELIGIBILITY_PORT,
  type FraudAccountLimitPort,
  type FraudPaymentEligibilityPort,
} from '../fraud/index.js';
import {
  WALLET_HOLD_PORT,
  WalletLedgerService,
  WalletsModule,
  type WalletHoldPort,
} from '../wallets/index.js';
import { PaymentCreationController } from './api/payment-creation.controller.js';
import { CreatePaymentService } from './application/create-payment.service.js';
import type { PaymentOutcomeApplier } from './application/payment-creation.types.js';

const PAYMENT_ORCHESTRATION_CLOCK = Symbol('PAYMENT_ORCHESTRATION_CLOCK');

@Module({
  imports: [
    PaymentsModule,
    WalletsModule,
    BillerCatalogModule,
    FeesModule,
    BillerIntegrationModule,
    FraudModule,
  ],
  controllers: [PaymentCreationController],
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
        IdempotencyService,
        FRAUD_PAYMENT_ELIGIBILITY_PORT,
        FRAUD_ACCOUNT_LIMIT_PORT,
        PAYMENT_ORCHESTRATION_CLOCK,
      ],
    },
  ],
})
export class PaymentOrchestrationModule {}
