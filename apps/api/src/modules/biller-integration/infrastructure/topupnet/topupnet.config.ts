export interface TopUpNetConfig {
  readonly baseUrl: string;
  readonly callbackUrl: string;
  readonly callbackSecret: string;
  readonly timeoutMs: number;
}

export const TOPUPNET_CONFIG = Symbol('TOPUPNET_CONFIG');
export const DEFAULT_TOPUPNET_BASE_URL = 'http://localhost:4003';
export const DEFAULT_TOPUPNET_CALLBACK_URL =
  'http://localhost:3000/v1/callbacks/topupnet';
export const DEFAULT_TOPUPNET_CALLBACK_SECRET =
  'test-secret-topupnet-callback';
export const DEFAULT_TOPUPNET_TIMEOUT_MS = 10_000;

const MAX_TIMEOUT_MS = 120_000;

export function readTopUpNetConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): TopUpNetConfig {
  return {
    baseUrl: readHttpUrl(
      env.TOPUPNET_BASE_URL,
      DEFAULT_TOPUPNET_BASE_URL,
      'TOPUPNET_BASE_URL',
    ),
    callbackUrl: readHttpUrl(
      env.TOPUPNET_CALLBACK_URL,
      DEFAULT_TOPUPNET_CALLBACK_URL,
      'TOPUPNET_CALLBACK_URL',
    ),
    callbackSecret: readCallbackSecret(env),
    timeoutMs: readTimeoutMs(env.TOPUPNET_TIMEOUT_MS),
  };
}

function readCallbackSecret(
  env: Readonly<Record<string, string | undefined>>,
): string {
  const value =
    env.TOPUPNET_CALLBACK_SECRET?.trim() || DEFAULT_TOPUPNET_CALLBACK_SECRET;
  if (
    env.NODE_ENV?.trim() === 'production' &&
    Buffer.byteLength(value, 'utf8') < 32
  ) {
    throw new Error(
      'Invalid TOPUPNET_CALLBACK_SECRET: production requires at least 32 bytes.',
    );
  }
  return value;
}

function readHttpUrl(
  raw: string | undefined,
  fallback: string,
  name: string,
): string {
  const value = raw?.trim() || fallback;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an http or https URL, got "${value}"`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${name} must be an http or https URL, got "${value}"`);
  }
  return value.replace(/\/+$/, '');
}

function readTimeoutMs(raw: string | undefined): number {
  const value = raw?.trim();
  if (!value) return DEFAULT_TOPUPNET_TIMEOUT_MS;
  const timeoutMs = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > MAX_TIMEOUT_MS
  ) {
    throw new Error(
      `TOPUPNET_TIMEOUT_MS must be a whole number of milliseconds from 1 to ${MAX_TIMEOUT_MS}, got "${value}"`,
    );
  }
  return timeoutMs;
}
