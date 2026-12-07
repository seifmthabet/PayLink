import type { Type } from '@nestjs/common';
import type { BillerAdapter } from '../application/ports/biller-adapter.port.js';

/**
 * Every biller integration PayLink runs. Adding a biller means writing one
 * adapter class and adding it here: that is the only registration step, and no
 * other module changes (hard case 8).
 *
 * Add each adapter as soon as it exists, for example:
 *   ElectroCoV1Adapter   (P2-30)
 *   AquaCoAdapter        (P2-31)
 *   TopUpNetAdapter      (P2-32)
 */
export const BILLER_ADAPTER_CLASSES: readonly Type<BillerAdapter>[] = [];
