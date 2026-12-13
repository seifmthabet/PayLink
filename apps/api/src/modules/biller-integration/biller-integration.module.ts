import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/index.js';
import { BillerCatalogModule } from '../biller-catalog/index.js';
import { PaymentsModule } from '../payments/index.js';
import {
  NETCO_BATCH_CLIENT,
  NETCO_BATCH_OPTIONS,
  NETCO_BATCH_STORE,
} from './application/netco-batch.port.js';
import { BILLER_ADAPTER_FACTORY } from './application/ports/biller-adapter.port.js';
import { billerAdapterProviders } from './infrastructure/biller-adapter.providers.js';
import { BILLER_ADAPTER_CLASSES } from './infrastructure/biller-adapters.registry.js';
import { DrizzleNetCoBatchStore } from './infrastructure/netco/drizzle-netco-batch.store.js';
import { HttpNetCoBatchClient } from './infrastructure/netco/netco-batch.client.js';
import {
  readNetCoConfig,
  NETCO_CONFIG,
  type NetCoConfig,
} from './infrastructure/netco/netco.config.js';
import { NetCoBatchWorker } from './infrastructure/netco/netco-batch.worker.js';

/**
 * Biller Integration module: one adapter per biller behind the BillerAdapter
 * port, and a factory that finds the right one by biller code.
 *
 * Only the factory is exported. Other modules never see a concrete adapter.
 */
@Module({
  imports: [DatabaseModule, BillerCatalogModule, PaymentsModule],
  providers: [
    DrizzleNetCoBatchStore,
    {
      provide: NETCO_BATCH_STORE,
      useExisting: DrizzleNetCoBatchStore,
    },
    {
      provide: NETCO_BATCH_OPTIONS,
      useFactory: (config: NetCoConfig) => ({
        pollIntervalMs: config.pollIntervalMs,
        retryDelayMs: config.retryDelayMs,
        maxRetryDelayMs: config.maxRetryDelayMs,
        leaseMs: config.leaseMs,
        uploadTime: config.uploadTime,
        timeZone: config.timeZone,
      }),
      inject: [NETCO_CONFIG],
    },
    {
      provide: NETCO_CONFIG,
      useFactory: () => readNetCoConfig(),
    },
    {
      provide: NETCO_BATCH_CLIENT,
      useFactory: (config: NetCoConfig) => new HttpNetCoBatchClient(config),
      inject: [NETCO_CONFIG],
    },
    ...billerAdapterProviders(BILLER_ADAPTER_CLASSES),
    NetCoBatchWorker,
  ],
  exports: [BILLER_ADAPTER_FACTORY],
})
export class BillerIntegrationModule {}
