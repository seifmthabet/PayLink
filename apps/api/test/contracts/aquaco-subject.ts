import { Money } from '@repo/shared-kernel';
import type { BillerAdapter } from '../../src/modules/biller-integration/index.js';
import { AquaCoAdapter } from '../../src/modules/biller-integration/infrastructure/aquaco/aquaco.adapter.js';
import type {
  BillerContractSubject,
  BillerScenario,
} from './biller-adapter.contract.js';

export interface AquaCoSubjectOptions {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly deadBaseUrl: string;
  arrange(
    scenario: Exclude<BillerScenario, 'UNREACHABLE'>,
  ): Promise<void> | void;
  dispose?(): Promise<void> | void;
}

export function createAquaCoContractSubject(
  options: AquaCoSubjectOptions,
): BillerContractSubject {
  const live = new AquaCoAdapter({
    baseUrl: options.baseUrl,
    timeoutMs: options.timeoutMs,
  });
  const dead = new AquaCoAdapter({
    baseUrl: options.deadBaseUrl,
    timeoutMs: options.timeoutMs,
  });
  let unreachable = false;
  const current = (): BillerAdapter => (unreachable ? dead : live);
  const adapter: BillerAdapter = {
    code: live.code,
    capabilities: live.capabilities,
    inquire: (request) => current().inquire(request),
    pay: (request) => current().pay(request),
    queryStatus: (reference) => current().queryStatus(reference),
  };

  return {
    adapter,
    knownAccountInputs: { accountNumber: 'WA-100245' },
    unknownAccountInputs: { accountNumber: 'WA-000000' },
    acceptedAmount: new Money('100.00', 'EGP'),
    arrange: async (scenario) => {
      if (scenario === 'UNREACHABLE') {
        unreachable = true;
        return;
      }
      unreachable = false;
      await options.arrange(scenario);
    },
    dispose: () => options.dispose?.(),
  };
}
