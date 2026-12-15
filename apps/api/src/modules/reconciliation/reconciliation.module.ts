import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { BillerIntegrationModule } from '../biller-integration/index.js';
import { DatabaseModule } from '../../database/index.js';
import {
  SETTLEMENT_FILE_INGESTOR,
  SETTLEMENT_FILE_STORE,
  SETTLEMENT_INGESTION_OPTIONS,
} from './application/settlement-file.port.js';
import { SettlementIngestionService } from './application/settlement-ingestion.service.js';
import { DrizzleSettlementFileStore } from './infrastructure/drizzle-settlement-file.store.js';
import {
  readSettlementIngestionConfig,
  SETTLEMENT_INGESTION_CONFIG,
  type SettlementIngestionConfig,
} from './infrastructure/settlement-ingestion.config.js';
import { SettlementIngestionWorker } from './infrastructure/settlement-ingestion.worker.js';

@Module({
  imports: [DatabaseModule, AuditModule, BillerIntegrationModule],
  providers: [
    DrizzleSettlementFileStore,
    {
      provide: SETTLEMENT_FILE_STORE,
      useExisting: DrizzleSettlementFileStore,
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
    SettlementIngestionWorker,
  ],
})
export class ReconciliationModule {}
