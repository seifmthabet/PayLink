import { describe, expect, it } from 'vitest';
import { readOutboxRelayOptions } from './outbox-options.js';

describe('readOutboxRelayOptions', () => {
  it('returns default tuning values when environment variables are absent', () => {
    expect(readOutboxRelayOptions({})).toEqual({
      batchSize: 20,
      pollIntervalMs: 1000,
      leaseMs: 30_000,
      baseRetryDelayMs: 1000,
      maxRetryDelayMs: 60_000,
    });
  });

  it('parses valid positive integers from environment variables', () => {
    expect(
      readOutboxRelayOptions({
        MESSAGING_OUTBOX_BATCH_SIZE: '50',
        MESSAGING_OUTBOX_POLL_MS: '250',
        MESSAGING_OUTBOX_LEASE_MS: '15000',
        MESSAGING_OUTBOX_RETRY_MS: '500',
        MESSAGING_OUTBOX_MAX_RETRY_MS: '120000',
      }),
    ).toEqual({
      batchSize: 50,
      pollIntervalMs: 250,
      leaseMs: 15_000,
      baseRetryDelayMs: 500,
      maxRetryDelayMs: 120_000,
    });
  });

  it('falls back to defaults for blank, zero, negative, or non-integer values', () => {
    expect(
      readOutboxRelayOptions({
        MESSAGING_OUTBOX_BATCH_SIZE: '  ',
        MESSAGING_OUTBOX_POLL_MS: '0',
        MESSAGING_OUTBOX_LEASE_MS: '-100',
        MESSAGING_OUTBOX_RETRY_MS: '12.5',
        MESSAGING_OUTBOX_MAX_RETRY_MS: 'not-a-number',
      }),
    ).toEqual({
      batchSize: 20,
      pollIntervalMs: 1000,
      leaseMs: 30_000,
      baseRetryDelayMs: 1000,
      maxRetryDelayMs: 60_000,
    });
  });
});
