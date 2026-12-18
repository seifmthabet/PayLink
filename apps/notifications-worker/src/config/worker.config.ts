import { registerAs } from '@nestjs/config';
import { readNotificationsOptions } from '@repo/notifications';

export const DEFAULT_WORKER_PORT = 3001;
export const DEFAULT_PREFETCH = 5;
export const DEFAULT_MAX_RETRIES = 3;
export const DEFAULT_RETRY_DELAYS_MS = [60_000, 300_000, 900_000] as const;

export const NOTIFICATIONS_WORKER_CONFIG = Symbol(
  'NOTIFICATIONS_WORKER_CONFIG',
);

export interface NotificationsWorkerConfig {
  readonly port: number;
  readonly prefetch: number;
  readonly maxRetries: number;
  readonly retryDelaysMs: readonly number[];
}

function readInteger(
  raw: string | undefined,
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined || raw.trim().length === 0) {
    return fallback;
  }
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(
      `Invalid ${key} "${raw}": expected an integer between ${min} and ${max}.`,
    );
  }
  return parsed;
}

/**
 * Parses the comma-separated retry delays for the SMS/push retry stages.
 * Exactly `maxRetries` positive integer delays are required so every retry
 * stage has a well-defined TTL wait queue.
 */
export function parseRetryDelaysMs(
  raw: string | undefined,
  maxRetries: number,
): readonly number[] {
  if (maxRetries === 0) {
    if (raw === undefined || raw.trim().length === 0) {
      return [];
    }
    throw new Error(
      'Invalid NOTIFICATIONS_RETRY_DELAYS_MS: no delays are allowed when NOTIFICATIONS_MAX_RETRIES is 0.',
    );
  }

  const rawValue =
    raw === undefined || raw.trim().length === 0
      ? DEFAULT_RETRY_DELAYS_MS.join(',')
      : raw;
  const parts = rawValue.split(',').map((part) => part.trim());
  if (parts.length !== maxRetries) {
    throw new Error(
      `Invalid NOTIFICATIONS_RETRY_DELAYS_MS "${rawValue}": expected exactly ${maxRetries} comma-separated positive integer delays.`,
    );
  }

  const delays = parts.map((part) => {
    if (!/^\d+$/.test(part)) {
      throw new Error(
        `Invalid NOTIFICATIONS_RETRY_DELAYS_MS "${rawValue}": every delay must be a positive integer in milliseconds.`,
      );
    }
    const parsed = Number(part);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      throw new Error(
        `Invalid NOTIFICATIONS_RETRY_DELAYS_MS "${rawValue}": every delay must be a positive integer in milliseconds.`,
      );
    }
    return parsed;
  });

  return delays;
}

export function readWorkerConfig(
  env: NodeJS.ProcessEnv = process.env,
): NotificationsWorkerConfig {
  const port = readInteger(
    env.NOTIFICATIONS_WORKER_PORT,
    'NOTIFICATIONS_WORKER_PORT',
    DEFAULT_WORKER_PORT,
    1,
    65_535,
  );
  const prefetch = readInteger(
    env.NOTIFICATIONS_PREFETCH,
    'NOTIFICATIONS_PREFETCH',
    DEFAULT_PREFETCH,
    1,
    10_000,
  );
  const maxRetries = readInteger(
    env.NOTIFICATIONS_MAX_RETRIES,
    'NOTIFICATIONS_MAX_RETRIES',
    DEFAULT_MAX_RETRIES,
    0,
    100,
  );
  const retryDelaysMs = parseRetryDelaysMs(
    env.NOTIFICATIONS_RETRY_DELAYS_MS,
    maxRetries,
  );

  return { port, prefetch, maxRetries, retryDelaysMs };
}

function requireUrl(
  env: Record<string, unknown>,
  key: string,
  protocols: readonly string[],
): string {
  const value = env[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Missing required environment variable "${key}"`);
  }
  const trimmed = value.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ${key}: expected a URL.`);
  }
  if (!protocols.includes(parsed.protocol)) {
    throw new Error(
      `Invalid ${key}: expected one of ${protocols.join(', ')} URLs.`,
    );
  }
  return trimmed;
}

export function validateWorkerEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  requireUrl(config, 'DATABASE_URL', ['postgres:', 'postgresql:']);
  requireUrl(config, 'RABBITMQ_URL', ['amqp:', 'amqps:']);
  readWorkerConfig(config as NodeJS.ProcessEnv);
  readNotificationsOptions(config as NodeJS.ProcessEnv);
  return config;
}

export const notificationsWorkerConfig = registerAs(
  'notificationsWorker',
  () => readWorkerConfig(process.env),
);
