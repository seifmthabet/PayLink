import { Money } from '@repo/shared-kernel';
import type { BillerAdapter } from '../../src/modules/biller-integration/index.js';
import { ElectroCoV1Adapter } from '../../src/modules/biller-integration/infrastructure/electroco/electroco-v1.adapter.js';
import type {
  BillerContractSubject,
  BillerScenario,
} from './biller-adapter.contract.js';

export interface ElectroCoSubjectOptions {
  /** Where the ElectroCo server (the stub, or the real mock) listens. */
  readonly baseUrl: string;
  /** A short read timeout, so the NO_ANSWER checks stay fast. */
  readonly timeoutMs: number;
  /** An address nothing listens on, for the UNREACHABLE checks. */
  readonly deadBaseUrl: string;
  /** Wire protocol selected by ELECTROCO_API_VERSION. Defaults to v1. */
  readonly apiVersion?: 'v1' | 'v2';
  /** Key id used to sign v2 requests. */
  readonly keyId?: string;
  /** HMAC secret used to sign v2 requests. */
  readonly signingSecret?: string;
  /** Puts the server into ACCEPT, REFUSE or NO_ANSWER. UNREACHABLE is handled here. */
  arrange(
    scenario: Exclude<BillerScenario, 'UNREACHABLE'>,
  ): Promise<void> | void;
  dispose?(): Promise<void> | void;
}

/**
 * Builds the contract-suite subject for the ElectroCo v1 adapter, whichever
 * server it talks to. The same suite therefore runs against the in-process stub
 * (every test run) and against the real mock in `apps/mock-billers` (opt-in).
 *
 * For UNREACHABLE the adapter is switched to a dead address: a connection
 * refused before anything is sent, exactly what a biller outage looks like.
 */
export function createElectroCoContractSubject(
  options: ElectroCoSubjectOptions,
): BillerContractSubject {
  const config = {
    timeoutMs: options.timeoutMs,
    ...(options.apiVersion === undefined
      ? {}
      : { apiVersion: options.apiVersion }),
    ...(options.keyId === undefined ? {} : { keyId: options.keyId }),
    ...(options.signingSecret === undefined
      ? {}
      : { signingSecret: options.signingSecret }),
  };
  const live = new ElectroCoV1Adapter({
    baseUrl: options.baseUrl,
    ...config,
  });
  const dead = new ElectroCoV1Adapter({
    baseUrl: options.deadBaseUrl,
    ...config,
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
    knownAccountInputs: { meterNumber: '10000001' },
    unknownAccountInputs: { meterNumber: '00000000' },
    acceptedAmount: new Money('350.00', 'EGP'),
    arrange: async (scenario) => {
      unreachable = scenario === 'UNREACHABLE';

      if (scenario !== 'UNREACHABLE') {
        await options.arrange(scenario);
      }
    },
    dispose: () => options.dispose?.(),
  };
}
