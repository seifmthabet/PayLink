import { SystemClock } from '@repo/shared-kernel';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConflictDomainError } from '../../../common/errors/domain.error.js';
import { IdempotencyService } from './idempotency.service.js';
import type {
  ClaimInput,
  ClaimResult,
  CompleteInput,
  IdempotencyRecord,
  IdempotencyStore,
  ReclaimInput,
  StoredResponse,
} from './idempotency-store.port.js';
import { TimeoutSleeper } from './sleeper.port.js';

type MutableIdempotencyRecord = {
  -readonly [Key in keyof IdempotencyRecord]: IdempotencyRecord[Key];
};

function cloneRecord(record: IdempotencyRecord): MutableIdempotencyRecord {
  return {
    ...record,
    response: record.response
      ? {
          status: record.response.status,
          body: structuredClone(record.response.body),
        }
      : null,
    lockedUntil: record.lockedUntil ? new Date(record.lockedUntil) : null,
    expiresAt: new Date(record.expiresAt),
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  };
}

/**
 * In-memory store that mirrors the guarantees of the Drizzle implementation:
 * atomic unique claim, guarded completion, lease reclaim, and release.
 */
class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly rows = new Map<string, MutableIdempotencyRecord>();

  private static mapKey(userId: string, key: string): string {
    return `${userId}\u0000${key}`;
  }

  async claim(input: ClaimInput): Promise<ClaimResult> {
    const mapKey = InMemoryIdempotencyStore.mapKey(input.userId, input.key);
    const existing = this.rows.get(mapKey);
    if (existing) {
      return { acquired: false, record: cloneRecord(existing) };
    }

    const record: IdempotencyRecord = {
      userId: input.userId,
      key: input.key,
      requestHash: input.requestHash,
      state: 'IN_PROGRESS',
      response: null,
      lockedUntil: new Date(input.lockedUntil),
      expiresAt: new Date(input.expiresAt),
      createdAt: new Date(input.now),
      updatedAt: new Date(input.now),
    };

    this.rows.set(mapKey, record);
    return { acquired: true };
  }

  async find(userId: string, key: string): Promise<IdempotencyRecord | null> {
    const record = this.rows.get(InMemoryIdempotencyStore.mapKey(userId, key));
    return record ? cloneRecord(record) : null;
  }

  async complete(input: CompleteInput): Promise<boolean> {
    const record = this.rows.get(
      InMemoryIdempotencyStore.mapKey(input.userId, input.key),
    );

    if (
      !record ||
      record.state !== 'IN_PROGRESS' ||
      record.requestHash !== input.requestHash
    ) {
      return false;
    }

    record.state = 'COMPLETED';
    record.response = {
      status: input.response.status,
      body: structuredClone(input.response.body),
    };
    record.lockedUntil = null;
    record.updatedAt = new Date(input.now);
    return true;
  }

  async release(input: {
    userId: string;
    key: string;
    requestHash: string;
  }): Promise<void> {
    const mapKey = InMemoryIdempotencyStore.mapKey(input.userId, input.key);
    const record = this.rows.get(mapKey);

    if (
      record &&
      record.state === 'IN_PROGRESS' &&
      record.requestHash === input.requestHash
    ) {
      this.rows.delete(mapKey);
    }
  }

  async reclaim(input: ReclaimInput): Promise<boolean> {
    const record = this.rows.get(
      InMemoryIdempotencyStore.mapKey(input.userId, input.key),
    );

    if (
      !record ||
      record.state !== 'IN_PROGRESS' ||
      record.requestHash !== input.requestHash ||
      record.response !== null
    ) {
      return false;
    }

    if (
      record.lockedUntil !== null &&
      record.lockedUntil.getTime() > input.now.getTime()
    ) {
      return false;
    }

    record.lockedUntil = new Date(input.lockedUntil);
    record.updatedAt = new Date(input.now);
    return true;
  }

  async deleteExpired(now: Date): Promise<number> {
    let removed = 0;

    for (const [mapKey, record] of this.rows) {
      if (record.expiresAt.getTime() <= now.getTime()) {
        this.rows.delete(mapKey);
        removed += 1;
      }
    }

    return removed;
  }

  seed(record: IdempotencyRecord): void {
    this.rows.set(
      InMemoryIdempotencyStore.mapKey(record.userId, record.key),
      cloneRecord(record),
    );
  }

  count(): number {
    return this.rows.size;
  }
}

const NOW = new Date('2026-01-01T00:00:00.000Z');

function createService(store: IdempotencyStore): IdempotencyService {
  return new IdempotencyService(
    store,
    new SystemClock(),
    new TimeoutSleeper(),
    {
      leaseMs: 30_000,
      waitMs: 5_000,
      pollMs: 50,
      ttlMs: 86_400_000,
    },
  );
}

function provisionalRecord(response: StoredResponse): IdempotencyRecord {
  return {
    userId: 'user-1',
    key: 'key-1',
    requestHash: 'hash-1',
    state: 'IN_PROGRESS',
    response,
    lockedUntil: new Date(NOW.getTime() + 30_000),
    expiresAt: new Date(NOW.getTime() + 86_400_000),
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe('IdempotencyService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('executes the handler once for a new key and stores the response', async () => {
    const store = new InMemoryIdempotencyStore();
    const service = createService(store);
    const handler = vi.fn(async () => ({ status: 201, body: { id: 'p1' } }));

    const result = await service.run({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      handler,
    });

    expect(result).toEqual({ status: 201, body: { id: 'p1' } });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(store.count()).toBe(1);
  });

  it('replays the first response for the same key and request hash', async () => {
    const store = new InMemoryIdempotencyStore();
    const service = createService(store);
    const handler = vi.fn(async () => ({ status: 201, body: { id: 'p1' } }));

    const first = await service.run({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      handler,
    });
    const second = await service.run({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      handler,
    });

    expect(second).toEqual(first);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('rejects a reused key with a different request hash with a 409 conflict', async () => {
    const store = new InMemoryIdempotencyStore();
    const service = createService(store);
    const handler = vi.fn(async () => ({ status: 201, body: { id: 'p1' } }));

    await service.run({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      handler,
    });

    await expect(
      service.run({
        userId: 'user-1',
        key: 'key-1',
        requestHash: 'hash-2',
        handler,
      }),
    ).rejects.toMatchObject({
      kind: 'CONFLICT',
      code: 'IDEMPOTENCY_KEY_REUSED',
    });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('treats the same key as distinct for different users', async () => {
    const store = new InMemoryIdempotencyStore();
    const service = createService(store);
    const handler = vi.fn(async () => ({ status: 201, body: { id: 'p1' } }));

    await service.run({
      userId: 'user-1',
      key: 'shared-key',
      requestHash: 'hash-1',
      handler,
    });
    await service.run({
      userId: 'user-2',
      key: 'shared-key',
      requestHash: 'hash-1',
      handler,
    });

    expect(handler).toHaveBeenCalledTimes(2);
    expect(store.count()).toBe(2);
  });

  it('executes once for parallel requests with the same key and replays the response', async () => {
    const store = new InMemoryIdempotencyStore();
    const service = createService(store);
    let resolveHandler!: (response: StoredResponse) => void;
    const handler = vi.fn(
      () =>
        new Promise<StoredResponse>((resolve) => {
          resolveHandler = resolve;
        }),
    );

    const requests = [
      service.run({
        userId: 'user-1',
        key: 'key-1',
        requestHash: 'hash-1',
        handler,
      }),
      service.run({
        userId: 'user-1',
        key: 'key-1',
        requestHash: 'hash-1',
        handler,
      }),
      service.run({
        userId: 'user-1',
        key: 'key-1',
        requestHash: 'hash-1',
        handler,
      }),
    ];

    await vi.advanceTimersByTimeAsync(0);
    resolveHandler({ status: 201, body: { id: 'p1' } });
    await vi.advanceTimersByTimeAsync(1_000);

    const results = await Promise.all(requests);

    expect(results).toEqual([
      { status: 201, body: { id: 'p1' } },
      { status: 201, body: { id: 'p1' } },
      { status: 201, body: { id: 'p1' } },
    ]);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(store.count()).toBe(1);
  });

  it('returns IDEMPOTENCY_IN_PROGRESS when the wait times out', async () => {
    const store = new InMemoryIdempotencyStore();
    const service = createService(store);
    let resolveHandler!: (response: StoredResponse) => void;
    const handler = vi.fn(
      () =>
        new Promise<StoredResponse>((resolve) => {
          resolveHandler = resolve;
        }),
    );

    const first = service.run({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      handler,
    });
    const second = service.run({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      handler,
    });
    // Attach the rejection handler before advancing timers so the rejection is
    // never reported as unhandled.
    const secondRejects = expect(second).rejects.toMatchObject({
      kind: 'CONFLICT',
      code: 'IDEMPOTENCY_IN_PROGRESS',
    });

    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(5_000);
    await secondRejects;

    resolveHandler({ status: 201, body: { id: 'p1' } });
    await vi.advanceTimersByTimeAsync(0);

    await expect(first).resolves.toEqual({
      status: 201,
      body: { id: 'p1' },
    });
  });

  it('reclaims an expired in-progress lease and runs the handler', async () => {
    const store = new InMemoryIdempotencyStore();
    const service = createService(store);
    store.seed({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      state: 'IN_PROGRESS',
      response: null,
      lockedUntil: new Date(NOW.getTime() - 1),
      expiresAt: new Date(NOW.getTime() + 86_400_000),
      createdAt: NOW,
      updatedAt: NOW,
    });
    const handler = vi.fn(async () => ({ status: 201, body: { id: 'p1' } }));

    const result = await service.run({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      handler,
    });

    expect(result).toEqual({ status: 201, body: { id: 'p1' } });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('releases the claim when the handler throws so the request can be retried', async () => {
    const store = new InMemoryIdempotencyStore();
    const service = createService(store);
    const failing = vi.fn(async () => {
      throw new Error('boom');
    });
    const succeeding = vi.fn(async () => ({
      status: 201,
      body: { id: 'p1' },
    }));

    await expect(
      service.run({
        userId: 'user-1',
        key: 'key-1',
        requestHash: 'hash-1',
        handler: failing,
      }),
    ).rejects.toThrow('boom');

    expect(store.count()).toBe(0);

    const result = await service.run({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      handler: succeeding,
    });

    expect(result).toEqual({ status: 201, body: { id: 'p1' } });
    expect(succeeding).toHaveBeenCalledTimes(1);
  });

  it('replays a stored error response without executing again', async () => {
    const store = new InMemoryIdempotencyStore();
    const service = createService(store);
    const handler = vi.fn(async () => ({
      status: 422,
      body: { code: 'INSUFFICIENT_FUNDS' },
    }));

    const first = await service.run({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      handler,
    });
    const second = await service.run({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      handler,
    });

    expect(first).toEqual({
      status: 422,
      body: { code: 'INSUFFICIENT_FUNDS' },
    });
    expect(second).toEqual(first);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('raises a ConflictDomainError for a reused key', async () => {
    const store = new InMemoryIdempotencyStore();
    const service = createService(store);
    const handler = vi.fn(async () => ({ status: 201, body: { id: 'p1' } }));

    await service.run({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      handler,
    });

    await expect(
      service.run({
        userId: 'user-1',
        key: 'key-1',
        requestHash: 'hash-2',
        handler,
      }),
    ).rejects.toBeInstanceOf(ConflictDomainError);
  });

  it('replays a provisional response while the payment is still being resolved', async () => {
    const store = new InMemoryIdempotencyStore();
    const service = createService(store);
    const provisional = {
      status: 202,
      body: {
        id: 'payment-1',
        reference: 'PAY-1',
        status: 'UNKNOWN',
        billerReference: null,
      },
    };
    store.seed({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      state: 'IN_PROGRESS',
      response: provisional,
      lockedUntil: new Date(NOW.getTime() + 60_000),
      expiresAt: new Date(NOW.getTime() + 86_400_000),
      createdAt: NOW,
      updatedAt: NOW,
    });
    const handler = vi.fn(async () => ({
      status: 200,
      body: { status: 'COMPLETED' },
    }));

    const result = await service.run({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      handler,
    });

    expect(result).toEqual(provisional);
    expect(handler).not.toHaveBeenCalled();
  });

  it('never reclaims a provisional payment response even after the lease expires', async () => {
    const store = new InMemoryIdempotencyStore();
    const service = createService(store);
    const provisional = { status: 202, body: { status: 'UNKNOWN' } };
    store.seed({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      state: 'IN_PROGRESS',
      response: provisional,
      lockedUntil: new Date(NOW.getTime() - 1_000),
      expiresAt: new Date(NOW.getTime() + 86_400_000),
      createdAt: NOW,
      updatedAt: NOW,
    });
    const handler = vi.fn(async () => ({ status: 200, body: {} }));

    const result = await service.run({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      handler,
    });

    expect(result).toEqual(provisional);
    expect(handler).not.toHaveBeenCalled();
  });

  it('keeps a provisional response when the handler fails after payment creation', async () => {
    const store = new InMemoryIdempotencyStore();
    const service = createService(store);
    const pending = { status: 202, body: { status: 'UNKNOWN' } };
    let calls = 0;
    const handler = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        store.seed({
          userId: 'user-1',
          key: 'key-1',
          requestHash: 'hash-1',
          state: 'IN_PROGRESS',
          response: pending,
          lockedUntil: new Date(NOW.getTime() + 60_000),
          expiresAt: new Date(NOW.getTime() + 86_400_000),
          createdAt: NOW,
          updatedAt: NOW,
        });
        throw new Error('timeout persistence failed');
      }
      return { status: 200, body: {} };
    });

    await expect(
      service.run({
        userId: 'user-1',
        key: 'key-1',
        requestHash: 'hash-1',
        handler,
      }),
    ).rejects.toThrow('timeout persistence failed');

    const replay = await service.run({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      handler,
    });

    expect(replay).toEqual(pending);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(store.count()).toBe(1);
  });

  it('returns a provisional response that appears while a duplicate is waiting', async () => {
    const store = new InMemoryIdempotencyStore();
    const service = createService(store);
    const provisional = { status: 202, body: { status: 'UNKNOWN' } };
    const emptyRecord: IdempotencyRecord = {
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      state: 'IN_PROGRESS',
      response: null,
      lockedUntil: new Date(NOW.getTime() + 30_000),
      expiresAt: new Date(NOW.getTime() + 86_400_000),
      createdAt: NOW,
      updatedAt: NOW,
    };
    store.seed(emptyRecord);
    const handler = vi.fn(async () => ({ status: 200, body: {} }));

    const duplicate = service.run({
      userId: 'user-1',
      key: 'key-1',
      requestHash: 'hash-1',
      handler,
    });
    const resolvesToProvisional =
      expect(duplicate).resolves.toEqual(provisional);

    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(50);
    // The creation transaction commits the provisional response after the
    // duplicate started waiting, even if the original lease has expired.
    store.seed({
      ...provisionalRecord(provisional),
      lockedUntil: new Date(NOW.getTime() - 1_000),
    });
    await vi.advanceTimersByTimeAsync(50);

    await resolvesToProvisional;
    expect(handler).not.toHaveBeenCalled();
  });
});
