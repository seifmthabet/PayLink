import { Module } from '@nestjs/common';
import { BILLER_ADAPTER_FACTORY } from './application/ports/biller-adapter.port.js';
import { billerAdapterProviders } from './infrastructure/biller-adapter.providers.js';
import { BILLER_ADAPTER_CLASSES } from './infrastructure/biller-adapters.registry.js';

/**
 * Biller Integration module: one adapter per biller behind the BillerAdapter
 * port, and a factory that finds the right one by biller code.
 *
 * Only the factory is exported. Other modules never see a concrete adapter.
 */
@Module({
  providers: billerAdapterProviders(BILLER_ADAPTER_CLASSES),
  exports: [BILLER_ADAPTER_FACTORY],
})
export class BillerIntegrationModule {}
