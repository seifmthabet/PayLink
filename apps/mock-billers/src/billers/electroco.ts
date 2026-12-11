import type { BillerDefinition } from './biller-definition.js';

/**
 * ElectroCo: electricity bills over REST and JSON, fast, confirmed immediately.
 * P2-36 adds inquiry by meter number, payment deduplicated by reference,
 * status by reference and the settlement list. P2-38 adds the v2 API.
 */
export const electroco: BillerDefinition = {
  code: 'ELECTROCO',
  name: 'ElectroCo',
  defaultPort: 4001,
  portEnvVar: 'MOCK_ELECTROCO_PORT',
  register: () => undefined,
  reset: () => undefined,
};
