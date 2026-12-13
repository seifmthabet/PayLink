import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/index.js';
import { DatabaseModule } from '../../database/index.js';
import {
  SETTLEMENT_FILE_INGESTOR,
  SETTLEMENT_FILE_STORE,
  SETTLEMENT_INGESTION_OPTIONS,
  SETTLEMENT_SOURCE_CLIENT,
} from './application/settlement-file.port.js';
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
  imports: [DatabaseModule, AuditModule],
  providers: [
    DrizzleSettlementFileStore,
    {
      provide: SETTLEMENT_FILE_STORE,
      useExisting: DrizzleSettlementFileStore,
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
