import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DrizzleNetCoBatchStore } from '../src/modules/biller-integration/infrastructure/netco/drizzle-netco-batch.store.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

describe('NetCo batch persistence (PostgreSQL)', () => {
  let testDb: StartedPostgresTestDatabase;
  let store: DrizzleNetCoBatchStore;

  beforeAll(async () => {
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });
    store = new DrizzleNetCoBatchStore(testDb.db);
  });

  beforeEach(async () => {
    await testDb.pool.query(
      'TRUNCATE TABLE "biller_integration"."netco_batch_items", "biller_integration"."netco_batches"',
    );
  });

  afterAll(async () => {
    await testDb?.stop();
  });

  it('durably queues idempotent requests and only one worker claims a daily batch', async () => {
    const input = {
      reference: 'PL-NETCO-PERSIST-1',
      account: 'NC-5001',
      amount: '10.00',
      businessDate: '2026-12-09',
    };
    await store.enqueue(input);
    await expect(store.enqueue(input)).resolves.toBeUndefined();
    await expect(
      store.enqueue({ ...input, account: 'NC-5002' }),
    ).rejects.toMatchObject({ code: 'NETCO_REFERENCE_CONFLICT' });

    const now = new Date('2026-12-10T00:00:00.000Z');
    const claims = await Promise.all([
      store.claimBatch('2026-12-09', now, 10_000),
      store.claimBatch('2026-12-09', now, 10_000),
    ]);
    const [batch] = claims.filter((claim) => claim !== null);
    expect(batch).toMatchObject({
      businessDate: '2026-12-09',
      content: 'reference,account,amount\nPL-NETCO-PERSIST-1,NC-5001,10.00\n',
      attempt: 1,
    });
    expect(claims.filter((claim) => claim !== null)).toHaveLength(1);
    await expect(
      store.claimBatch('2026-12-08', now, 10_000),
    ).resolves.toBeNull();
  });

  it('recovers submitted batches and unapplied outcomes from the database', async () => {
    const input = {
      reference: 'PL-NETCO-PERSIST-2',
      account: 'NC-5001',
      amount: '20.00',
      businessDate: '2026-12-10',
    };
    await store.enqueue(input);
    const now = new Date('2026-12-11T00:00:00.000Z');
    const batch = await store.claimBatch('2026-12-10', now, 10_000);
    if (!batch) throw new Error('expected a claimed batch');

    await store.markBatchSubmitted(
      batch.id,
      'NB-PERSIST-1',
      new Date(now.getTime() - 1),
    );
    const poll = await store.claimDueBatch(now, 10_000);
    expect(poll).toMatchObject({
      id: batch.id,
      batchReference: 'NB-PERSIST-1',
    });

    await store.completeBatch(batch.id, [
      {
        reference: input.reference,
        status: 'PAID',
        errorCode: '',
        billerReference: 'NB-PAYMENT-1',
      },
    ]);

    const restartedStore = new DrizzleNetCoBatchStore(testDb.db);
    await expect(
      restartedStore.findPayment(input.reference),
    ).resolves.toMatchObject({
      state: 'PAID',
      batchReference: 'NB-PERSIST-1',
      billerReference: 'NB-PAYMENT-1',
    });
    await expect(
      restartedStore.listPendingOutcomes(10),
    ).resolves.toContainEqual(
      expect.objectContaining({ reference: input.reference }),
    );
    await restartedStore.markOutcomeApplied(input.reference);
    await expect(restartedStore.listPendingOutcomes(10)).resolves.toEqual([]);
  });

  it('rejects result files with missing, extra, or duplicate references atomically', async () => {
    const input = {
      reference: 'PL-NETCO-PERSIST-3',
      account: 'NC-5001',
      amount: '30.00',
      businessDate: '2026-12-11',
    };
    await store.enqueue(input);
    const batch = await store.claimBatch(
      '2026-12-11',
      new Date('2026-12-12T00:00:00.000Z'),
      10_000,
    );
    if (!batch) throw new Error('expected a claimed batch');

    await expect(
      store.completeBatch(batch.id, [
        {
          reference: 'unexpected-reference',
          status: 'PAID',
          errorCode: '',
          billerReference: 'NB-PAYMENT-3',
        },
      ]),
    ).rejects.toThrow('do not match');

    await expect(store.findPayment(input.reference)).resolves.toMatchObject({
      state: 'PROCESSING',
      batchReference: null,
    });
  });
});
