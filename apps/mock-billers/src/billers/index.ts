import type { BillerDefinition } from './biller-definition.js';
import { aquaco } from './aquaco.js';
import { electroco } from './electroco.js';
import { topupnet } from './topupnet.js';

/**
 * Every mock biller the app starts, each on its own port (decision D2-100).
 * NetCo (a daily batch file, optional) would be one more line here.
 */
export const BILLER_DEFINITIONS: readonly BillerDefinition[] = [
  electroco,
  aquaco,
  topupnet,
];
