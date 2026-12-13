import type { Type } from '@nestjs/common';
import type { BillerAdapter } from '../application/ports/biller-adapter.port.js';
import { AquaCoAdapter } from './aquaco/aquaco.adapter.js';
import { ElectroCoV1Adapter } from './electroco/electroco-v1.adapter.js';

/**
 * Every biller integration PayLink runs. Adding a biller means writing one
 * adapter class and adding it here: that is the only registration step, and no
 * other module changes (hard case 8).
 *
 * Still to come:
 *   TopUpNetAdapter      (P2-32)
 */
export const BILLER_ADAPTER_CLASSES: readonly Type<BillerAdapter>[] = [
  ElectroCoV1Adapter,
  AquaCoAdapter,
];
