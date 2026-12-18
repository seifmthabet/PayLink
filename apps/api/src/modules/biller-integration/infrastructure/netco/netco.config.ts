import { mockBillerServiceUrl } from '../biller-service-url.js';

export interface NetCoConfig {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly pollIntervalMs: number;
  readonly retryDelayMs: number;
  readonly maxRetryDelayMs: number;
  readonly leaseMs: number;
  readonly uploadTime: string;
  readonly timeZone: string;
}

export const NETCO_CONFIG = Symbol('NETCO_CONFIG');
export const DEFAULT_NETCO_BASE_URL = 'http://localhost:4004';
export const DEFAULT_NETCO_TIMEOUT_MS = 10_000;
export const DEFAULT_NETCO_POLL_INTERVAL_MS = 30_000;
export const DEFAULT_NETCO_RETRY_DELAY_MS = 60_000;
export const DEFAULT_NETCO_MAX_RETRY_DELAY_MS = 3_600_000;
export const DEFAULT_NETCO_LEASE_MS = 180_000;
export const DEFAULT_NETCO_UPLOAD_TIME = '00:00';
export const DEFAULT_NETCO_TIME_ZONE = 'Africa/Cairo';

export function readNetCoConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): NetCoConfig {
  const baseUrl =
    env.NETCO_BASE_URL?.trim() ||
    mockBillerServiceUrl(env.MOCK_BILLERS_URL, 'netco') ||
    DEFAULT_NETCO_BASE_URL;
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error(
      `NETCO_BASE_URL must be an http or https URL, got "${baseUrl}"`,
    );
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(
      `NETCO_BASE_URL must be an http or https URL, got "${baseUrl}"`,
    );
  }

  const timeZone = env.TZ_BUSINESS?.trim() || DEFAULT_NETCO_TIME_ZONE;
  try {
    new Intl.DateTimeFormat('en', { timeZone }).format();
  } catch {
    throw new Error(
      `TZ_BUSINESS must be a valid IANA time zone, got "${timeZone}"`,
    );
  }

  const uploadTime =
    env.NETCO_BATCH_UPLOAD_TIME?.trim() || DEFAULT_NETCO_UPLOAD_TIME;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(uploadTime)) {
    throw new Error(
      `NETCO_BATCH_UPLOAD_TIME must use 24-hour HH:mm format, got "${uploadTime}"`,
    );
  }

  const timeoutMs = readInteger(
    env.NETCO_TIMEOUT_MS,
    DEFAULT_NETCO_TIMEOUT_MS,
    1,
    120_000,
    'NETCO_TIMEOUT_MS',
  );
  const retryDelayMs = readInteger(
    env.NETCO_BATCH_RETRY_DELAY_MS,
    DEFAULT_NETCO_RETRY_DELAY_MS,
    100,
    3_600_000,
    'NETCO_BATCH_RETRY_DELAY_MS',
  );
  const maxRetryDelayMs = readInteger(
    env.NETCO_BATCH_MAX_RETRY_DELAY_MS,
    DEFAULT_NETCO_MAX_RETRY_DELAY_MS,
    100,
    86_400_000,
    'NETCO_BATCH_MAX_RETRY_DELAY_MS',
  );
  const leaseMs = readInteger(
    env.NETCO_BATCH_LEASE_MS,
    DEFAULT_NETCO_LEASE_MS,
    1_000,
    600_000,
    'NETCO_BATCH_LEASE_MS',
  );
  if (maxRetryDelayMs < retryDelayMs) {
    throw new Error(
      'NETCO_BATCH_MAX_RETRY_DELAY_MS must not be less than NETCO_BATCH_RETRY_DELAY_MS',
    );
  }
  if (leaseMs <= timeoutMs) {
    throw new Error(
      'NETCO_BATCH_LEASE_MS must be greater than NETCO_TIMEOUT_MS',
    );
  }

  return {
    baseUrl: baseUrl.replace(/\/+$/, ''),
    timeoutMs,
    pollIntervalMs: readInteger(
      env.NETCO_BATCH_POLL_INTERVAL_MS,
      DEFAULT_NETCO_POLL_INTERVAL_MS,
      100,
      3_600_000,
      'NETCO_BATCH_POLL_INTERVAL_MS',
    ),
    retryDelayMs,
    maxRetryDelayMs,
    leaseMs,
    uploadTime,
    timeZone,
  };
}

function readInteger(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
  name: string,
): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}`);
  }
  return value;
}
