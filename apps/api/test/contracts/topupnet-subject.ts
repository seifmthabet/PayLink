import { Money } from '@repo/shared-kernel';
import type { BillerAdapter } from '../../src/modules/biller-integration/index.js';
import { TopUpNetAdapter } from '../../src/modules/biller-integration/infrastructure/topupnet/topupnet.adapter.js';
import type {
  BillerContractSubject,
  BillerScenario,
} from './biller-adapter.contract.js';

export interface TopUpNetSubjectOptions {
  readonly baseUrl: string;
  readonly callbackUrl: string;
  readonly timeoutMs: number;
  readonly deadBaseUrl: string;
  arrange(
    scenario: Exclude<BillerScenario, 'UNREACHABLE'>,
  ): Promise<void> | void;
  dispose?(): Promise<void> | void;
}

export function createTopUpNetContractSubject(
  options: TopUpNetSubjectOptions,
): BillerContractSubject {
  const live = new TopUpNetAdapter({
    baseUrl: options.baseUrl,
    callbackUrl: options.callbackUrl,
    callbackSecret: 'test-secret-topupnet-callback',
    timeoutMs: options.timeoutMs,
  });
  const dead = new TopUpNetAdapter({
    baseUrl: options.deadBaseUrl,
    callbackUrl: options.callbackUrl,
    callbackSecret: 'test-secret-topupnet-callback',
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
    knownAccountInputs: { msisdn: '01000000001' },
    unknownAccountInputs: { msisdn: '01000000002' },
    acceptedAmount: new Money('10.00', 'EGP'),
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
