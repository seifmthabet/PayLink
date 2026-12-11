import { findClosedPort } from './contracts/electroco-stub-server.js';
import { describeBillerAdapterContract } from './contracts/biller-adapter.contract.js';
import { createElectroCoContractSubject } from './contracts/electroco-subject.js';

/**
 * The shared contract suite against the REAL ElectroCo mock (apps/mock-billers),
 * not the in-process stub. Skipped unless ELECTROCO_MOCK_URL is set.
 *
 * Start the mock, then run this file from apps/api:
 *
 *   docker compose up -d mock-billers          (or: pnpm --filter mock-billers dev)
 *   $env:ELECTROCO_MOCK_URL = "http://localhost:4001"
 *   pnpm exec vitest run --config ./vitest.config.e2e.ts test/electroco-mock.e2e-spec.ts
 *
 * It uses the mock's own control endpoint to make it refuse or go slow, and
 * resets the mock before and after every test.
 */
const mockUrl = process.env.ELECTROCO_MOCK_URL?.replace(/\/+$/, '');
const controlUrl = resolveControlUrl(mockUrl);

/** How long the mock waits when told to be slow. The adapter below gives up sooner. */
const SLOW_MS = 1000;
const ADAPTER_TIMEOUT_MS = 200;

async function control(
  path: '/__control/reset' | '/__control/behaviors',
  body?: Record<string, unknown>,
): Promise<void> {
  const response = await fetch(`${controlUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? { scope: 'all' }),
  });

  if (!response.ok) {
    throw new Error(`The mock control endpoint answered ${response.status}`);
  }
}

function resolveControlUrl(billerUrl: string | undefined): string | undefined {
  if (billerUrl === undefined) return undefined;
  const configured = process.env.MOCK_CONTROL_URL?.replace(/\/+$/, '');
  if (configured !== undefined) return configured;
  const url = new URL(billerUrl);
  url.port = '4000';
  return url.toString().replace(/\/+$/, '');
}

describe.skipIf(mockUrl === undefined)(
  'ElectroCoV1Adapter against the real ElectroCo mock',
  () => {
    describeBillerAdapterContract(
      'ElectroCoV1Adapter against the ElectroCo mock (apps/mock-billers)',
      async () => {
        await control('/__control/reset');
        const deadPort = await findClosedPort();

        return createElectroCoContractSubject({
          baseUrl: mockUrl as string,
          timeoutMs: ADAPTER_TIMEOUT_MS,
          deadBaseUrl: `http://127.0.0.1:${deadPort}`,
          arrange: async (scenario) => {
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
          },
          dispose: async () => {
            await control('/__control/reset');
          },
        });
      },
    );
  },
);
