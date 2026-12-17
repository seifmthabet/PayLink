import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import {
  BillerCatalogModule,
  CATALOG_QUERY_PORT,
  type CatalogQueryPort,
} from '../biller-catalog/index.js';
import {
  BillerIntegrationModule,
  SETTLEMENT_SOURCE_REGISTRY,
  type SettlementSourceRegistry,
} from '../biller-integration/index.js';
import {
  PaymentsModule,
  RECONCILIATION_PAYMENT_PORT,
  type ReconciliationPaymentPort,
} from '../payments/index.js';
import { DatabaseModule } from '../../database/index.js';
import { SupportReconciliationController } from './api/support-reconciliation.controller.js';
import {
  RECONCILIATION_DIFFERENCE_STORE,
  type ReconciliationDifferenceStore,
} from './application/reconciliation-difference.port.js';
import { ReconciliationReportService } from './application/reconciliation-report.service.js';
import {
  SETTLEMENT_FILE_INGESTOR,
  SETTLEMENT_FILE_STORE,
  SETTLEMENT_INGESTION_OPTIONS,
  type SettlementFileStore,
  type SettlementIngestionOptions,
} from './application/settlement-file.port.js';
import { SettlementIngestionService } from './application/settlement-ingestion.service.js';
import { DrizzleReconciliationDifferenceStore } from './infrastructure/drizzle-reconciliation-difference.store.js';
import { DrizzleSettlementFileStore } from './infrastructure/drizzle-settlement-file.store.js';
import {
  readSettlementIngestionConfig,
  SETTLEMENT_INGESTION_CONFIG,
  type SettlementIngestionConfig,
} from './infrastructure/settlement-ingestion.config.js';
import { ReconciliationNightlyWorker } from './infrastructure/reconciliation-nightly.worker.js';
import { SettlementIngestionWorker } from './infrastructure/settlement-ingestion.worker.js';

@Module({
  imports: [
    DatabaseModule,
    AuditModule,
    BillerCatalogModule,
    BillerIntegrationModule,
    PaymentsModule,
  ],
  controllers: [SupportReconciliationController],
  providers: [
    DrizzleSettlementFileStore,
    {
      provide: SETTLEMENT_FILE_STORE,
      useExisting: DrizzleSettlementFileStore,
    },
    DrizzleReconciliationDifferenceStore,
    {
      provide: RECONCILIATION_DIFFERENCE_STORE,
      useExisting: DrizzleReconciliationDifferenceStore,
    },
    {
      provide: SETTLEMENT_FILE_INGESTOR,
      useFactory: (store: DrizzleSettlementFileStore) =>
        new SettlementIngestionService(store),
      inject: [SETTLEMENT_FILE_STORE],
    },
    {
      provide: SETTLEMENT_INGESTION_CONFIG,
      useFactory: () => readSettlementIngestionConfig(),
    },
    {
      provide: SETTLEMENT_INGESTION_OPTIONS,
      useFactory: (config: SettlementIngestionConfig) => ({
        pollIntervalMs: config.pollIntervalMs,
        timeZone: config.timeZone,
      }),
      inject: [SETTLEMENT_INGESTION_CONFIG],
    },
    {
      provide: ReconciliationReportService,
      useFactory: (
        files: SettlementFileStore,
        payments: ReconciliationPaymentPort,
        catalog: CatalogQueryPort,
        differences: ReconciliationDifferenceStore,
        sources: SettlementSourceRegistry,
        options: SettlementIngestionOptions,
      ) =>
        new ReconciliationReportService(
          files,
          payments,
          catalog,
          differences,
          sources.sources.map((source) => source.billerCode),
          options.timeZone,
        ),
      inject: [
        SETTLEMENT_FILE_STORE,
        RECONCILIATION_PAYMENT_PORT,
        CATALOG_QUERY_PORT,
        RECONCILIATION_DIFFERENCE_STORE,
        SETTLEMENT_SOURCE_REGISTRY,
        SETTLEMENT_INGESTION_OPTIONS,
      ],
    },
    SettlementIngestionWorker,
    ReconciliationNightlyWorker,
  ],
  exports: [ReconciliationReportService, RECONCILIATION_DIFFERENCE_STORE],
})
export class ReconciliationModule {}
