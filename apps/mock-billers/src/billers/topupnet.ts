import type { BillerDefinition } from './biller-definition.js';

/**
 * TopUpNet: mobile top-ups over REST and JSON, asynchronous: it replies
 * "accepted" first, then calls PayLink's callback URL later. P2-37 adds the
 * endpoints and the callback, which `duplicateCallback` sends twice.
 */
export const topupnet: BillerDefinition = {
  code: 'TOPUPNET',
  name: 'TopUpNet',
  defaultPort: 4003,
  portEnvVar: 'MOCK_TOPUPNET_PORT',
  register: () => undefined,
  reset: () => undefined,
};
