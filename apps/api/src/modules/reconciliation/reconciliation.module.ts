import { Module } from '@nestjs/common';
import {
  BillerCatalogModule,
  CATALOG_QUERY_PORT,
} from '../biller-catalog/index.js';
import {
  PAYMENT_RECONCILIATION_READ_PORT,
  PaymentsModule,
  type PaymentReconciliationReadPort,
} from '../payments/index.js';
import { AuditModule } from '../audit/index.js';
import { DatabaseModule } from '../../database/index.js';
import { SupportReconciliationController } from './api/support-reconciliation.controller.js';
import { ReconciliationReportService } from './application/reconciliation-report.service.js';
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

@Module({
  imports: [DatabaseModule, AuditModule, BillerCatalogModule, PaymentsModule],
  controllers: [SupportReconciliationController],
  providers: [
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
