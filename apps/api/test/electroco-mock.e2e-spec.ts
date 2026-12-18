import { afterAll, beforeAll } from 'vitest';
import {
  createMockBillers,
  type MockBillersInstance,
} from '../../mock-billers/src/app.js';
import { loadConfig } from '../../mock-billers/src/config.js';
import { findClosedPort } from './contracts/electroco-stub-server.js';
import { describeBillerAdapterContract } from './contracts/biller-adapter.contract.js';
import { createElectroCoContractSubject } from './contracts/electroco-subject.js';

/**
 * The shared contract suite against the REAL ElectroCo mock (apps/mock-billers),
 * not the in-process stub. It starts an in-memory mock automatically; set
 * ELECTROCO_MOCK_URL (and optionally MOCK_CONTROL_URL) to target an already
 * running mock instead.
 *
 * It uses the mock's own control endpoint to make it refuse or go slow, and
 * resets the mock before and after every test.
 */
const externalMockUrl = process.env.ELECTROCO_MOCK_URL?.replace(/\/+$/, '');

let mockUrl: string | undefined;
let controlUrl: string | undefined;
let localMock: MockBillersInstance | undefined;

/** How long the mock waits when told to be slow. The adapter below gives up sooner. */
const SLOW_MS = 1000;
const ADAPTER_TIMEOUT_MS = 200;

async function control(
  path: '/__control/reset' | '/__control/behaviors',
  body?: Record<string, unknown>,
): Promise<void> {
  if (controlUrl === undefined) {
    throw new Error('The ElectroCo mock control URL is not configured');
  }

  const response = await fetch(`${controlUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? { scope: 'all' }),
  });

  if (!response.ok) {
    throw new Error(`The mock control endpoint answered ${response.status}`);
  }
}

function resolveControlUrl(billerUrl: string): string {
  const configured = process.env.MOCK_CONTROL_URL?.replace(/\/+$/, '');
  if (configured !== undefined) return configured;
  const url = new URL(billerUrl);
  url.port = '4000';
  return url.toString().replace(/\/+$/, '');
}

beforeAll(async () => {
  if (externalMockUrl !== undefined) {
    mockUrl = externalMockUrl;
    controlUrl = resolveControlUrl(externalMockUrl);
    return;
  }

  localMock = await createMockBillers(
    loadConfig({
      ...process.env,
      CONTROL_PORT: '0',
      ELECTROCO_PORT: '0',
      AQUACO_PORT: '0',
      TOPUPNET_PORT: '0',
      NETCO_PORT: 'off',
      BIND_HOST: '127.0.0.1',
      DB_PATH: ':memory:',
      SEED_ON_START: 'true',
      BILL_MODE: 'consumable',
      DELAY_SCALE: '1',
      AQUACO_MIN_DELAY_MS: '0',
      AQUACO_MAX_DELAY_MS: '0',
      ELECTROCO_DELAY_MS: '0',
      TOPUPNET_CALLBACK_DELAY_MS: '0',
      TOPUPNET_CALLBACK_RETRIES_MS: '0',
      NETCO_RESULT_DELAY_MS: '0',
      REQUEST_LOG: 'off',
    }),
  );
  mockUrl = `http://127.0.0.1:${localMock.ports.electroco}`;
  controlUrl = `http://127.0.0.1:${localMock.ports.control}`;
});

afterAll(async () => {
  await localMock?.close();
  localMock = undefined;
});

function arrangeElectroCoMock() {
  return async (scenario: 'ACCEPT' | 'REFUSE' | 'NO_ANSWER') => {
    if (scenario === 'REFUSE') {
      await control('/__control/behaviors', {
        biller: 'ELECTROCO',
        operation: 'pay',
        fail_with: 'REFUSED_BY_TEST',
        remaining: 1,
      });
    } else if (scenario === 'NO_ANSWER') {
      await control('/__control/behaviors', {
        biller: 'ELECTROCO',
        delay_ms: SLOW_MS,
        delay_mode: 'after',
      });
    } else {
      await control('/__control/reset', { scope: 'behaviors' });
    }
  };
}

describe('ElectroCoV1Adapter against the real ElectroCo mock', () => {
  describeBillerAdapterContract(
    'ElectroCoV1Adapter against the ElectroCo mock (apps/mock-billers)',
    async () => {
      if (mockUrl === undefined) {
        throw new Error('The ElectroCo mock URL is not configured');
      }

      await control('/__control/reset');
      const deadPort = await findClosedPort();

      return createElectroCoContractSubject({
        baseUrl: mockUrl,
        timeoutMs: ADAPTER_TIMEOUT_MS,
        deadBaseUrl: `http://127.0.0.1:${deadPort}`,
        arrange: arrangeElectroCoMock(),
        dispose: async () => {
          await control('/__control/reset');
        },
      });
    },
    { liveInquiry: true, asyncPayments: false },
  );
});

describe('ElectroCoV2Adapter against the real ElectroCo mock', () => {
  describeBillerAdapterContract(
    'ElectroCoV2Adapter against the ElectroCo mock (apps/mock-billers)',
    async () => {
      if (mockUrl === undefined) {
        throw new Error('The ElectroCo mock URL is not configured');
      }

      await control('/__control/reset');
      const deadPort = await findClosedPort();

      return createElectroCoContractSubject({
        baseUrl: mockUrl,
        timeoutMs: ADAPTER_TIMEOUT_MS,
        deadBaseUrl: `http://127.0.0.1:${deadPort}`,
        apiVersion: 'v2',
        keyId: 'paylink-test',
        signingSecret: 'test-secret-electroco-v2',
        arrange: arrangeElectroCoMock(),
        dispose: async () => {
          await control('/__control/reset');
        },
      });
    },
    { liveInquiry: true, asyncPayments: false },
  );
});
