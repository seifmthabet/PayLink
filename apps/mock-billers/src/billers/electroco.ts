import type { BillerDefinition } from './biller-definition.js';
import { registerElectrocoV1Routes } from './electroco-v1/routes.js';
import { ElectroCoStore, type Clock } from './electroco-v1/store.js';

export interface ElectrocoOptions {
  /** The time source for receipt and settlement dates. Tests pass a fixed clock. */
  readonly now?: Clock;
}

/**
 * ElectroCo: electricity bills over REST and JSON, fast, confirmed immediately.
 *
 * P2-36 is the v1 API (see `electroco-v1/routes.ts`): inquiry by meter number,
 * payment deduplicated by reference, status by reference and the settlement
 * list. P2-38 adds the v2 API.
 *
 * Every call builds its own in-memory data, so tests can run in parallel
 * without sharing payments.
 */
export function createElectroco(options: ElectrocoOptions = {}): BillerDefinition {
  const store = new ElectroCoStore(options.now ?? (() => new Date()));

  return {
    code: 'ELECTROCO',
    name: 'ElectroCo',
    defaultPort: 4001,
    portEnvVar: 'MOCK_ELECTROCO_PORT',
    register: (app) => {
      registerElectrocoV1Routes(app, store);
    },
    reset: () => {
      store.reset();
    },
  };
}

export const electroco: BillerDefinition = createElectroco();
