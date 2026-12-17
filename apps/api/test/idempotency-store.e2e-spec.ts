import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { SystemClock } from '@repo/shared-kernel';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { IdempotencyService } from '../src/modules/payments/index.js';
import { TimeoutSleeper } from '../src/modules/payments/application/sleeper.port.js';
import { DrizzleIdempotencyStore } from '../src/modules/payments/infrastructure/drizzle-idempotency.store.js';
import { idempotencyKeys } from '../src/modules/payments/infrastructure/idempotency-key.schema.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

function postgresErrorCode(error: unknown): string | undefined {
  let current: unknown = error;

  while (current && typeof current === 'object') {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string') {
      return code;
    }
    current = (current as { cause?: unknown }).cause;
  }

  return undefined;
}

describe('idempotency store (PostgreSQL)', () => {
  let testDb: StartedPostgresTestDatabase;

  beforeAll(async () => {
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });
  });

  afterAll(async () => {
    await testDb?.stop();
  });

  it('rejects a duplicate (user, key) at the database level', async () => {
    const now = new Date();
    const userId = randomUUID();
    const values = {
      userId,
      key: 'duplicate',
      requestHash: 'hash-1',
      state: 'IN_PROGRESS' as const,
      lockedUntil: new Date(now.getTime() + 30_000),
      expiresAt: new Date(now.getTime() + 86_400_000),
      createdAt: now,
      updatedAt: now,
    };

    await testDb.db
      .insert(idempotencyKeys)
      .values({ ...values, id: randomUUID() });

    let error: unknown;
    try {
      await testDb.db
        .insert(idempotencyKeys)
        .values({ ...values, id: randomUUID(), requestHash: 'hash-2' });
    } catch (caught) {
      error = caught;
    }

    expect(postgresErrorCode(error)).toBe('23505');
  });

  it('lets exactly one of many concurrent claims win', async () => {
    const store = new DrizzleIdempotencyStore(testDb.db);
    const now = new Date();
    const userId = randomUUID();
    const input = {
      userId,
      key: 'parallel-claim',
      requestHash: 'hash-1',
      lockedUntil: new Date(now.getTime() + 30_000),
      expiresAt: new Date(now.getTime() + 86_400_000),
      now,
    };

    const results = await Promise.all(
      Array.from({ length: 8 }, () => store.claim(input)),
    );

    expect(results.filter((result) => result.acquired)).toHaveLength(1);
    expect(results.filter((result) => !result.acquired)).toHaveLength(7);

    const rows = await testDb.db
      .select()
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.userId, userId),
          eq(idempotencyKeys.key, input.key),
        ),
      );
    expect(rows).toHaveLength(1);
  });

  it('replays the stored response and executes the handler once', async () => {
    const store = new DrizzleIdempotencyStore(testDb.db);
    const service = new IdempotencyService(
      store,
      new SystemClock(),
      new TimeoutSleeper(),
      { leaseMs: 5_000, waitMs: 2_000, pollMs: 10, ttlMs: 60_000 },
    );
    const userId = randomUUID();
    const handler = vi.fn(async () => ({
      status: 201,
      body: { id: 'payment-1' },
    }));

    const first = await service.run({
      userId,
      key: 'replay',
      requestHash: 'hash-1',
      handler,
    });
    const second = await service.run({
      userId,
      key: 'replay',
      requestHash: 'hash-1',
      handler,
    });

    expect(first).toEqual({ status: 201, body: { id: 'payment-1' } });
    expect(second).toEqual(first);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('executes once under parallel requests and gives every caller the response', async () => {
    const store = new DrizzleIdempotencyStore(testDb.db);
    const service = new IdempotencyService(
      store,
      new SystemClock(),
      new TimeoutSleeper(),
      { leaseMs: 5_000, waitMs: 2_000, pollMs: 10, ttlMs: 60_000 },
    );
    const userId = randomUUID();
    let calls = 0;
    const handler = async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 50));
      return { status: 201, body: { id: 'payment-1' } };
    };

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        service.run({
          userId,
          key: 'parallel-run',
          requestHash: 'hash-1',
          handler,
        }),
      ),
    );

    expect(calls).toBe(1);
    expect(results).toEqual(
      Array.from({ length: 5 }, () => ({
        status: 201,
        body: { id: 'payment-1' },
      })),
    );
  });

  it('rejects the same key with a different request hash', async () => {
    const store = new DrizzleIdempotencyStore(testDb.db);
    const service = new IdempotencyService(
      store,
      new SystemClock(),
      new TimeoutSleeper(),
      { leaseMs: 5_000, waitMs: 2_000, pollMs: 10, ttlMs: 60_000 },
    );
    const userId = randomUUID();
    const handler = vi.fn(async () => ({
      status: 201,
      body: { id: 'payment-1' },
    }));

    await service.run({
      userId,
      key: 'hash-mismatch',
      requestHash: 'hash-1',
      handler,
    });

    await expect(
      service.run({
        userId,
        key: 'hash-mismatch',
        requestHash: 'hash-2',
        handler,
      }),
    ).rejects.toMatchObject({
      kind: 'CONFLICT',
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('deletes expired records', async () => {
    const store = new DrizzleIdempotencyStore(testDb.db);
    const now = new Date();

    await store.claim({
      userId: randomUUID(),
      key: 'expired',
      requestHash: 'hash-1',
      lockedUntil: now,
      expiresAt: new Date(now.getTime() - 1),
      now,
    });

    await expect(store.deleteExpired(now)).resolves.toBeGreaterThanOrEqual(1);
  });

  it('refuses to reclaim an in-progress record that has a provisional response', async () => {
    const store = new DrizzleIdempotencyStore(testDb.db);
    const now = new Date();
    const userId = randomUUID();
    const key = 'provisional-reclaim';
    await store.claim({
      userId,
      key,
      requestHash: 'hash-1',
      lockedUntil: new Date(now.getTime() - 1_000),
      expiresAt: new Date(now.getTime() + 86_400_000),
      now,
    });
    await testDb.db
      .update(idempotencyKeys)
      .set({
        responseStatus: 202,
        responseBody: { status: 'UNKNOWN' },
        lockedUntil: new Date(now.getTime() - 1_000),
      })
      .where(
        and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.key, key)),
      );

    const reclaimed = await store.reclaim({
      userId,
      key,
      requestHash: 'hash-1',
      lockedUntil: new Date(now.getTime() + 30_000),
      now,
    });

    expect(reclaimed).toBe(false);
    const record = await store.find(userId, key);
    expect(record).toMatchObject({
      state: 'IN_PROGRESS',
      response: { status: 202, body: { status: 'UNKNOWN' } },
      lockedUntil: new Date(now.getTime() - 1_000),
    });
  });
});
