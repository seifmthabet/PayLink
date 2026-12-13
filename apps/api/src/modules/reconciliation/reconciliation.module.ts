import { Module } from '@nestjs/common';
import { SystemClock, type Clock } from '@repo/shared-kernel';
import { MessagingModule } from '../../messaging/index.js';
import {
  BillerCatalogModule,
  CATALOG_QUERY_PORT,
} from '../biller-catalog/index.js';
import {
  BillerOutcomeHandler,
  PAYMENT_RECONCILIATION_READ_PORT,
  PaymentsModule,
  type PaymentReconciliationReadPort,
} from '../payments/index.js';
import { AuditModule } from '../audit/index.js';
import { DatabaseModule } from '../../database/index.js';
import { OutboxModule } from '../outbox/index.js';
import { AdminReconciliationController } from './api/admin-reconciliation.controller.js';
import { SupportReconciliationController } from './api/support-reconciliation.controller.js';
import { ReconciliationReportService } from './application/reconciliation-report.service.js';
import {
  RECONCILIATION_CLOCK,
  RECONCILIATION_RUN_PUBLISHER,
  type ReconciliationRunPublisher,
} from './application/reconciliation-run.port.js';
import { ReconciliationRunTriggerService } from './application/reconciliation-run-trigger.service.js';
import { ReconciliationRunWorker } from './application/reconciliation-run.worker.js';
import {
  SETTLEMENT_FILE_INGESTOR,
  SETTLEMENT_FILE_STORE,
  SETTLEMENT_INGESTION_OPTIONS,
  SETTLEMENT_SOURCE_CLIENT,
  type SettlementIngestionOptions,
} from './application/settlement-file.port.js';
import type { SettlementFileStore } from './application/settlement-file.port.js';
import type { CatalogQueryPort } from '../biller-catalog/index.js';
import { SettlementIngestionService } from './application/settlement-ingestion.service.js';
import { DrizzleSettlementFileStore } from './infrastructure/drizzle-settlement-file.store.js';
import { HttpSettlementSourceClient } from './infrastructure/http-settlement-source.client.js';
import {
  readSettlementIngestionConfig,
  SETTLEMENT_INGESTION_CONFIG,
  type SettlementIngestionConfig,
} from './infrastructure/settlement-ingestion.config.js';
import {
  AquaCoSettlementAdapter,
  ElectroCoSettlementAdapter,
  NetCoSettlementAdapter,
  TopUpNetSettlementAdapter,
} from './infrastructure/settlement-adapters.js';
import { SettlementIngestionWorker } from './infrastructure/settlement-ingestion.worker.js';
import { NightlyReconciliationCron } from './infrastructure/nightly-reconciliation.cron.js';
import { ReconciliationRunConsumer } from './infrastructure/reconciliation-run.consumer.js';
import { ReconciliationRunEventPublisher } from './infrastructure/reconciliation-run.publisher.js';

@Module({
  imports: [
    DatabaseModule,
    AuditModule,
    BillerCatalogModule,
    PaymentsModule,
    MessagingModule,
    OutboxModule,
  ],
  controllers: [AdminReconciliationController, SupportReconciliationController],
  providers: [
    { provide: RECONCILIATION_CLOCK, useValue: new SystemClock() },
    ReconciliationRunEventPublisher,
    {
      provide: RECONCILIATION_RUN_PUBLISHER,
      useExisting: ReconciliationRunEventPublisher,
    },
    {
      provide: ReconciliationRunTriggerService,
      useFactory: (publisher: ReconciliationRunPublisher, clock: Clock) =>
        new ReconciliationRunTriggerService(publisher, clock),
      inject: [RECONCILIATION_RUN_PUBLISHER, RECONCILIATION_CLOCK],
    },
    {
      provide: ReconciliationRunWorker,
      useFactory: (
        reports: ReconciliationReportService,
        outcomes: BillerOutcomeHandler,
      ) => new ReconciliationRunWorker(reports, outcomes),
      inject: [ReconciliationReportService, BillerOutcomeHandler],
    },
    NightlyReconciliationCron,
    ReconciliationRunConsumer,
    DrizzleSettlementFileStore,
    {
      provide: SETTLEMENT_FILE_STORE,
      useExisting: DrizzleSettlementFileStore,
    },
    {
      provide: ReconciliationReportService,
      useFactory: (
        files: SettlementFileStore,
        payments: PaymentReconciliationReadPort,
        catalog: CatalogQueryPort,
        options: SettlementIngestionOptions,
      ) =>
        new ReconciliationReportService(
          files,
          payments,
          catalog,
          options.timeZone,
        ),
      inject: [
        SETTLEMENT_FILE_STORE,
        PAYMENT_RECONCILIATION_READ_PORT,
        CATALOG_QUERY_PORT,
        SETTLEMENT_INGESTION_OPTIONS,
      ],
    },
    {
      provide: SETTLEMENT_FILE_INGESTOR,
      useFactory: (store: DrizzleSettlementFileStore) =>
        new SettlementIngestionService(store, [
          new ElectroCoSettlementAdapter(),
          new AquaCoSettlementAdapter(),
          new TopUpNetSettlementAdapter(),
          new NetCoSettlementAdapter(),
        ]),
      inject: [SETTLEMENT_FILE_STORE],
    },
    {
      provide: SETTLEMENT_INGESTION_CONFIG,
      useFactory: () => readSettlementIngestionConfig(),
    },
    {
      provide: SETTLEMENT_SOURCE_CLIENT,
      useFactory: (config: SettlementIngestionConfig) =>
        new HttpSettlementSourceClient(config),
      inject: [SETTLEMENT_INGESTION_CONFIG],
    },
    {
      provide: SETTLEMENT_INGESTION_OPTIONS,
      useFactory: (config: SettlementIngestionConfig) => ({
        pollIntervalMs: config.pollIntervalMs,
        timeZone: config.timeZone,
      }),
      inject: [SETTLEMENT_INGESTION_CONFIG],
    },
    SettlementIngestionWorker,
  ],
})
export class ReconciliationModule {}
