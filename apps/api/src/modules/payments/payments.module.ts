import { Module } from '@nestjs/common';
import { SystemClock, type Clock } from '@repo/shared-kernel';

import {
  AUDIT_TRANSACTION_FACTORY,
  AuditModule,
  type AuditTransactionFactory,
} from '../audit/index.js';
import {
  BillerCatalogModule,
  CATALOG_QUERY_PORT,
  type CatalogQueryPort,
} from '../biller-catalog/index.js';
import { DATABASE_CONNECTION, type Database } from '../../database/index.js';
import {
  OUTBOX_PAYMENT_EVENT_READ_PORT,
  OUTBOX_WRITER,
  OutboxModule,
  type OutboxPaymentEventReadPort,
  type OutboxWriter,
} from '../outbox/index.js';
import {
  PAYMENT_LEDGER_READ_PORT,
  WALLET_HOLD_PORT,
  WalletsModule,
  type PaymentLedgerReadPort,
} from '../wallets/index.js';
import { BillerOutcomeHandler } from './application/biller-outcome.handler.js';
import { ApplyBillerCallbackService } from './application/apply-biller-callback.service.js';
import {
  BILLER_OUTCOME_LOGGER,
  PAYMENT_OUTCOME_HANDLER,
  PAYMENT_OUTCOME_TRANSACTION_PORT,
  type BillerOutcomeLogger,
  type BillerOutcomeSettlement,
  type PaymentOutcomeTransactionPort,
} from './application/biller-outcome.port.js';
import {
  PAYMENT_CREATION_TRANSACTION_PORT,
  type PaymentCreationTransactionPort,
} from './application/payment-creation.port.js';
import { IdempotencyService } from './application/idempotency.service.js';
import {
  IDEMPOTENCY_STORE,
  type IdempotencyStore,
} from './application/idempotency-store.port.js';
import {
  PAYMENT_QUERY_PORT,
  type PaymentQueryPort,
  RECONCILIATION_PAYMENT_PORT,
} from './application/payment-query.port.js';
import { GetPaymentByReferenceService } from './application/get-payment-by-reference.service.js';
import { ListPaymentsService } from './application/list-payments.service.js';
import {
  SLEEPER,
  TimeoutSleeper,
  type Sleeper,
} from './application/sleeper.port.js';
import { PaymentQueryController } from './api/payment-query.controller.js';
import { SupportPaymentQueryController } from './api/support-payment-query.controller.js';
import { DrizzleIdempotencyStore } from './infrastructure/drizzle-idempotency.store.js';
import { DrizzlePaymentCreationTransaction } from './infrastructure/drizzle-payment-creation.transaction.js';
import { DrizzlePaymentOutcomeTransaction } from './infrastructure/drizzle-payment-outcome.transaction.js';
import { DrizzlePaymentQueryAdapter } from './infrastructure/drizzle-payment-query.adapter.js';
import { DrizzleReconciliationPaymentAdapter } from './infrastructure/drizzle-reconciliation-payment.adapter.js';
import { NestBillerOutcomeLogger } from './infrastructure/nest-biller-outcome.logger.js';
import { PAYMENT_LIMIT_USAGE_PORT } from './application/payment-limit-usage.port.js';
import { DrizzlePaymentLimitUsageAdapter } from './infrastructure/drizzle-payment-limit-usage.adapter.js';

const CLOCK = Symbol('CLOCK');

@Module({
  imports: [AuditModule, OutboxModule, WalletsModule, BillerCatalogModule],
  controllers: [PaymentQueryController, SupportPaymentQueryController],
  providers: [
    { provide: CLOCK, useValue: new SystemClock() },
    { provide: SLEEPER, useValue: new TimeoutSleeper() },
    DrizzleIdempotencyStore,
    DrizzlePaymentLimitUsageAdapter,
    {
      provide: PAYMENT_LIMIT_USAGE_PORT,
      useExisting: DrizzlePaymentLimitUsageAdapter,
    },
    { provide: IDEMPOTENCY_STORE, useExisting: DrizzleIdempotencyStore },
    DrizzlePaymentQueryAdapter,
    { provide: PAYMENT_QUERY_PORT, useExisting: DrizzlePaymentQueryAdapter },
    DrizzleReconciliationPaymentAdapter,
    {
      provide: RECONCILIATION_PAYMENT_PORT,
      useExisting: DrizzleReconciliationPaymentAdapter,
    },
    {
      provide: ApplyBillerCallbackService,
      useFactory: (
        query: PaymentQueryPort,
        catalog: CatalogQueryPort,
        outcomes: BillerOutcomeHandler,
      ): ApplyBillerCallbackService =>
        new ApplyBillerCallbackService(query, catalog, outcomes),
      inject: [PAYMENT_QUERY_PORT, CATALOG_QUERY_PORT, BillerOutcomeHandler],
    },
    {
      provide: GetPaymentByReferenceService,
      useFactory: (
        query: PaymentQueryPort,
        ledger: PaymentLedgerReadPort,
        outbox: OutboxPaymentEventReadPort,
        catalog: CatalogQueryPort,
      ): GetPaymentByReferenceService =>
        new GetPaymentByReferenceService(query, ledger, outbox, catalog),
      inject: [
        PAYMENT_QUERY_PORT,
        PAYMENT_LEDGER_READ_PORT,
        OUTBOX_PAYMENT_EVENT_READ_PORT,
        CATALOG_QUERY_PORT,
      ],
    },
    {
      provide: ListPaymentsService,
      useFactory: (query: PaymentQueryPort): ListPaymentsService =>
        new ListPaymentsService(query),
      inject: [PAYMENT_QUERY_PORT],
    },
    {
      provide: IdempotencyService,
      useFactory: (
        store: IdempotencyStore,
        clock: Clock,
        sleeper: Sleeper,
      ): IdempotencyService => new IdempotencyService(store, clock, sleeper),
      inject: [IDEMPOTENCY_STORE, CLOCK, SLEEPER],
    },
    {
      provide: PAYMENT_CREATION_TRANSACTION_PORT,
      useFactory: (
        db: Database,
        clock: Clock,
        auditFactory: AuditTransactionFactory,
      ): PaymentCreationTransactionPort =>
        new DrizzlePaymentCreationTransaction(db, clock, auditFactory),
      inject: [DATABASE_CONNECTION, CLOCK, AUDIT_TRANSACTION_FACTORY],
    },
    {
      provide: PAYMENT_OUTCOME_TRANSACTION_PORT,
      useFactory: (
        db: Database,
        auditFactory: AuditTransactionFactory,
        outbox: OutboxWriter,
        clock: Clock,
      ): PaymentOutcomeTransactionPort =>
        new DrizzlePaymentOutcomeTransaction(db, auditFactory, outbox, clock),
      inject: [
        DATABASE_CONNECTION,
        AUDIT_TRANSACTION_FACTORY,
        OUTBOX_WRITER,
        CLOCK,
      ],
    },
    {
      provide: BILLER_OUTCOME_LOGGER,
      useClass: NestBillerOutcomeLogger,
    },
    {
      provide: BillerOutcomeHandler,
      useFactory: (
        transactions: PaymentOutcomeTransactionPort,
        settlement: BillerOutcomeSettlement,
        logger: BillerOutcomeLogger,
        clock: Clock,
      ): BillerOutcomeHandler =>
        new BillerOutcomeHandler(transactions, settlement, logger, clock),
      inject: [
        PAYMENT_OUTCOME_TRANSACTION_PORT,
        WALLET_HOLD_PORT,
        BILLER_OUTCOME_LOGGER,
        CLOCK,
      ],
    },
    {
      provide: PAYMENT_OUTCOME_HANDLER,
      useExisting: BillerOutcomeHandler,
    },
  ],
  exports: [
    IdempotencyService,
    ApplyBillerCallbackService,
    BillerOutcomeHandler,
    BILLER_OUTCOME_LOGGER,
    PAYMENT_CREATION_TRANSACTION_PORT,
    PAYMENT_OUTCOME_HANDLER,
    PAYMENT_QUERY_PORT,
    PAYMENT_LIMIT_USAGE_PORT,
    RECONCILIATION_PAYMENT_PORT,
  ],
})
export class PaymentsModule {}
