import type { Provider, Type } from '@nestjs/common';
import { BillerAdapterFactory } from '../application/biller-adapter.factory.js';
import {
  BILLER_ADAPTER_FACTORY,
  BILLER_ADAPTERS,
  type BillerAdapter,
} from '../application/ports/biller-adapter.port.js';

/**
 * Turns a list of adapter classes into the providers the module needs: each
 * adapter, the list of all adapters, and the factory built from that list.
 *
 * The module calls this with the real registry. A test can call it with the
 * registry plus a fake adapter to prove that a new biller needs no other change.
 */
export function billerAdapterProviders(
  adapterClasses: readonly Type<BillerAdapter>[],
): Provider[] {
  return [
    ...adapterClasses,
    {
      provide: BILLER_ADAPTERS,
      useFactory: (...adapters: BillerAdapter[]): BillerAdapter[] => adapters,
      inject: [...adapterClasses],
    },
    {
      provide: BILLER_ADAPTER_FACTORY,
      useFactory: (adapters: BillerAdapter[]): BillerAdapterFactory =>
        new BillerAdapterFactory(adapters),
      inject: [BILLER_ADAPTERS],
    },
  ];
}
