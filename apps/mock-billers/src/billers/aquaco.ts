import type { BillerDefinition } from './biller-definition.js';

/**
 * AquaCo: water bills over SOAP-style XML, slow (2 to 4 seconds), with its own
 * error codes. P2-37 adds the XML endpoints and the amount check.
 */
export const aquaco: BillerDefinition = {
  code: 'AQUACO',
  name: 'AquaCo',
  defaultPort: 4002,
  portEnvVar: 'MOCK_AQUACO_PORT',
  register: () => undefined,
  reset: () => undefined,
};
