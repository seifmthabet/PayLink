import type { Envelope, PaymentCompleted } from '@repo/contracts';
import { describe, expect, it, vi } from 'vitest';
import { DomainValidationError } from '../../../common/errors/domain.error.js';
import type { Database } from '../../../database/index.js';
import { DrizzleOutboxStore } from './drizzle-outbox.store.js';

function sampleEnvelope(
  overrides: Partial<Envelope<PaymentCompleted>> = {},
): Envelope<PaymentCompleted> {
  return {
    messageId: 'msg-1',
    type: 'payment.completed',
    version: 1,
    occurredAt: '2026-12-06T18:00:00.000Z',
    payload: {
      paymentId: 'pay-1',
      reference: 'REF-1',
      customerId: 'cust-1',
      total: '100.00',
    },
    ...overrides,
  };
}

describe('DrizzleOutboxStore', () => {
  it('rejects enqueue when tx is not a database executor', async () => {
    const db = {} as unknown as Database;
    const store = new DrizzleOutboxStore(db);

    await expect(store.enqueue(sampleEnvelope(), null)).rejects.toThrow(
      DomainValidationError,
    );
    await expect(store.enqueue(sampleEnvelope(), {})).rejects.toThrow(
      'Outbox enqueue requires an active database transaction executor',
    );
  });

  it('rejects enqueue when occurredAt is not a valid timestamp', async () => {
    const db = {} as unknown as Database;
    const store = new DrizzleOutboxStore(db);
    const tx = { insert: vi.fn() };

    await expect(
      store.enqueue(sampleEnvelope({ occurredAt: 'not-a-date' }), tx),
    ).rejects.toThrow(DomainValidationError);
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('returns an empty batch without querying when limit or leaseMs is non-positive', async () => {
    const execute = vi.fn();
    const db = { execute } as unknown as Database;
    const store = new DrizzleOutboxStore(db);

    await expect(store.claimBatch(0, 1000)).resolves.toEqual([]);
    await expect(store.claimBatch(10, 0)).resolves.toEqual([]);
    expect(execute).not.toHaveBeenCalled();
  });
});
