import { mockBillerServiceUrl } from '../biller-service-url.js';

/** Where ElectroCo is and how long PayLink waits for it (decision D2-082). */
export interface ElectroCoConfig {
  /** Base URL without a trailing slash, for example http://mock-billers:4001. */
  readonly baseUrl: string;
  /** Read timeout in milliseconds. No answer in time means TIMEOUT (hard case 2). */
  readonly timeoutMs: number;
  /** Selects the biller's wire protocol without changing the canonical adapter port. */
  readonly apiVersion?: 'v1' | 'v2';
  /** Key identifier used to sign ElectroCo v2 requests. */
  readonly keyId?: string;
  /** HMAC secret used to sign ElectroCo v2 requests. */
  readonly signingSecret?: string;
}

/** The mock biller on the developer machine. Compose sets ELECTROCO_BASE_URL. */
export const DEFAULT_ELECTROCO_BASE_URL = 'http://localhost:4001';

/** FR-13: a live biller has 10 seconds to answer. */
export const DEFAULT_ELECTROCO_TIMEOUT_MS = 10_000;
export const DEFAULT_ELECTROCO_API_VERSION = 'v1';

const MAX_TIMEOUT_MS = 120_000;

/**
 * Reads ElectroCo's endpoint, protocol version and timeout. Selecting v2
 * requires its key id and secret; invalid settings fail at startup.
 */
export function readElectroCoConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ElectroCoConfig {
  const apiVersion =
    env.ELECTROCO_API_VERSION?.trim() || DEFAULT_ELECTROCO_API_VERSION;
  if (apiVersion !== 'v1' && apiVersion !== 'v2') {
    throw new Error(
      `ELECTROCO_API_VERSION must be "v1" or "v2", got "${apiVersion}"`,
    );
  }

  const base = {
    baseUrl: readBaseUrl(
      env.ELECTROCO_BASE_URL?.trim() ||
        mockBillerServiceUrl(env.MOCK_BILLERS_URL, 'electroco'),
    ),
    timeoutMs: readTimeoutMs(env.ELECTROCO_TIMEOUT_MS),
    apiVersion,
  } as const;

  if (apiVersion === 'v1') return base;

  const keyId = env.ELECTROCO_V2_KEY_ID?.trim();
  const signingSecret = env.ELECTROCO_V2_SECRET?.trim();
  if (!keyId || !/^[\w.-]{1,64}$/.test(keyId)) {
    throw new Error(
      'ELECTROCO_V2_KEY_ID must contain 1 to 64 letters, digits, dots, underscores or hyphens when ELECTROCO_API_VERSION=v2',
    );
  }
  if (!signingSecret) {
    throw new Error(
      'ELECTROCO_V2_SECRET is required when ELECTROCO_API_VERSION=v2',
    );
  }

  return {
    ...base,
    apiVersion: 'v2',
    keyId,
    signingSecret,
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
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > MAX_TIMEOUT_MS
  ) {
    throw new Error(
      `ELECTROCO_TIMEOUT_MS must be a whole number of milliseconds from 1 to ${MAX_TIMEOUT_MS}, got "${value}"`,
    );
  }

  return timeoutMs;
}
