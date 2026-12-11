/** Where ElectroCo is and how long PayLink waits for it (decision D2-082). */
export interface ElectroCoConfig {
  /** Base URL without a trailing slash, for example http://mock-billers:4001. */
  readonly baseUrl: string;
  /** Read timeout in milliseconds. No answer in time means TIMEOUT (hard case 2). */
  readonly timeoutMs: number;
}

/** The mock biller on the developer machine. Compose sets ELECTROCO_BASE_URL. */
export const DEFAULT_ELECTROCO_BASE_URL = 'http://localhost:4001';

/** FR-13: a live biller has 10 seconds to answer. */
export const DEFAULT_ELECTROCO_TIMEOUT_MS = 10_000;

const MAX_TIMEOUT_MS = 120_000;

/**
 * Reads the ElectroCo settings from the environment (`ELECTROCO_BASE_URL` and
 * `ELECTROCO_TIMEOUT_MS`). A wrong value stops the application at startup with
 * a clear message, instead of failing on the first payment.
 */
export function readElectroCoConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ElectroCoConfig {
  return {
    baseUrl: readBaseUrl(env.ELECTROCO_BASE_URL),
    timeoutMs: readTimeoutMs(env.ELECTROCO_TIMEOUT_MS),
  };
}

function readBaseUrl(raw: string | undefined): string {
  const value = raw?.trim();
  if (!value) {
    return DEFAULT_ELECTROCO_BASE_URL;
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(
      `ELECTROCO_BASE_URL must be an http or https URL, got "${value}"`,
    );
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(
      `ELECTROCO_BASE_URL must be an http or https URL, got "${value}"`,
    );
  }

  return value.replace(/\/+$/, '');
}

function readTimeoutMs(raw: string | undefined): number {
  const value = raw?.trim();
  if (!value) {
    return DEFAULT_ELECTROCO_TIMEOUT_MS;
  }

  const timeoutMs = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new Error(
      `ELECTROCO_TIMEOUT_MS must be a whole number of milliseconds from 1 to ${MAX_TIMEOUT_MS}, got "${value}"`,
    );
  }

  return timeoutMs;
}
