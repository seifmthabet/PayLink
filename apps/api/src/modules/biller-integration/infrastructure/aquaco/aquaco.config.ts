import { mockBillerServiceUrl } from '../biller-service-url.js';

export interface AquaCoConfig {
  readonly baseUrl: string;
  readonly timeoutMs: number;
}

export const DEFAULT_AQUACO_BASE_URL = 'http://localhost:4002';
export const DEFAULT_AQUACO_TIMEOUT_MS = 10_000;

const MAX_TIMEOUT_MS = 120_000;

export function readAquaCoConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): AquaCoConfig {
  return {
    baseUrl: readBaseUrl(
      env.AQUACO_BASE_URL?.trim() ||
        mockBillerServiceUrl(env.MOCK_BILLERS_URL, 'aquaco'),
    ),
    timeoutMs: readTimeoutMs(env.AQUACO_TIMEOUT_MS),
  };
}

function readBaseUrl(raw: string | undefined): string {
  const value = raw?.trim();
  if (!value) return DEFAULT_AQUACO_BASE_URL;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(
      `AQUACO_BASE_URL must be an http or https URL, got "${value}"`,
    );
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(
      `AQUACO_BASE_URL must be an http or https URL, got "${value}"`,
    );
  }

  return value.replace(/\/+$/, '');
}

function readTimeoutMs(raw: string | undefined): number {
  const value = raw?.trim();
  if (!value) return DEFAULT_AQUACO_TIMEOUT_MS;

  const timeoutMs = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > MAX_TIMEOUT_MS
  ) {
    throw new Error(
      `AQUACO_TIMEOUT_MS must be a whole number of milliseconds from 1 to ${MAX_TIMEOUT_MS}, got "${value}"`,
    );
  }

  return timeoutMs;
}
