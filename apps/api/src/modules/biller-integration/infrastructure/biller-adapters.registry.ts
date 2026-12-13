import type { Type } from '@nestjs/common';
import type { BillerAdapter } from '../application/ports/biller-adapter.port.js';
import { AquaCoAdapter } from './aquaco/aquaco.adapter.js';
import { ElectroCoV1Adapter } from './electroco/electroco-v1.adapter.js';
import { NetCoAdapter } from './netco/netco.adapter.js';
import { TopUpNetAdapter } from './topupnet/topupnet.adapter.js';

/**
 * Every biller integration PayLink runs. Stateless adapters are registered
 * here; adapters with durable resources also wire those providers in the
 * integration module.
 *
 */
export const BILLER_ADAPTER_CLASSES: readonly Type<BillerAdapter>[] = [
  ElectroCoV1Adapter,
  AquaCoAdapter,
  TopUpNetAdapter,
  NetCoAdapter,
];
