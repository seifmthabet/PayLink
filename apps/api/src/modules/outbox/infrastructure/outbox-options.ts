import type { OutboxRelayOptions } from '../application/outbox.port.js';

const DEFAULT_BATCH_SIZE = 20;
const DEFAULT_POLL_INTERVAL_MS = 1000;
const DEFAULT_LEASE_MS = 30_000;
const DEFAULT_BASE_RETRY_DELAY_MS = 1000;
const DEFAULT_MAX_RETRY_DELAY_MS = 60_000;

function positiveInteger(
  name: string,
  fallback: number,
  env: NodeJS.ProcessEnv,
): number {
  const raw = env[name];
  if (raw === undefined || raw.trim().length === 0) {
    return fallback;
  }

  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export function readOutboxRelayOptions(
  env: NodeJS.ProcessEnv = process.env,
): OutboxRelayOptions {
  return {
    batchSize: positiveInteger(
      'MESSAGING_OUTBOX_BATCH_SIZE',
      DEFAULT_BATCH_SIZE,
      env,
    ),
    pollIntervalMs: positiveInteger(
      'MESSAGING_OUTBOX_POLL_MS',
      DEFAULT_POLL_INTERVAL_MS,
      env,
    ),
    leaseMs: positiveInteger(
      'MESSAGING_OUTBOX_LEASE_MS',
      DEFAULT_LEASE_MS,
      env,
    ),
    baseRetryDelayMs: positiveInteger(
      'MESSAGING_OUTBOX_RETRY_MS',
      DEFAULT_BASE_RETRY_DELAY_MS,
      env,
    ),
    maxRetryDelayMs: positiveInteger(
      'MESSAGING_OUTBOX_MAX_RETRY_MS',
      DEFAULT_MAX_RETRY_DELAY_MS,
      env,
    ),
  };
}
