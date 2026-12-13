import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DrizzleAuditTransactionFactory } from '../src/modules/audit/infrastructure/drizzle-audit-transaction.factory.js';
import { DrizzleSettlementFileStore } from '../src/modules/reconciliation/infrastructure/drizzle-settlement-file.store.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

describe('settlement file persistence (PostgreSQL)', () => {
  let testDb: StartedPostgresTestDatabase;
  let store: DrizzleSettlementFileStore;

  beforeAll(async () => {
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });
    store = new DrizzleSettlementFileStore(
      testDb.db,
      new DrizzleAuditTransactionFactory(),
    );
  });

  afterAll(async () => testDb?.stop());

  it('stores the source file, normalized items, and audit atomically and idempotently', async () => {
    const input = {
      billerCode: 'AQUACO' as const,
      businessDate: '2026-12-01',
      fileName: 'aquaco-2026-12-01.csv',
      sha256: 'a'.repeat(64),
      content:
        'reference,biller_reference,account_ref,amount,status,timestamp\n' +
        'PL-1,RCPT-1,ACCOUNT-1,350.00,PAID,2026-12-01T10:00:00.000Z\n',
      items: [
        {
          reference: 'PL-1',
          billerReference: 'RCPT-1',
          accountReference: 'ACCOUNT-1',
          amount: '350.00',
          status: 'PAID' as const,
          settledAt: '2026-12-01T10:00:00.000Z',
        },
      ],
    };

    const first = await store.ingest(input);
    const second = await store.ingest(input);

    expect(first).toMatchObject({ itemCount: 1, duplicate: false });
    expect(second).toMatchObject({
      id: first.id,
      itemCount: 1,
      duplicate: true,
    });

    const files = await testDb.pool.query(
      'SELECT id, content, item_count FROM reconciliation.settlement_files WHERE id = $1',
      [first.id],
    );
    const items = await testDb.pool.query(
      'SELECT reference, amount, status FROM reconciliation.reconciliation_items WHERE settlement_file_id = $1',
      [first.id],
    );
    const audits = await testDb.pool.query(
      `SELECT id FROM audit.audit_log
       WHERE entity_type = 'settlement_file' AND entity_id = $1
         AND action = 'reconciliation.settlement_file.ingested'`,
      [first.id],
    );

    expect(files.rows).toHaveLength(1);
    expect(files.rows[0]).toMatchObject({
      content: input.content,
      item_count: 1,
    });
    expect(items.rows).toEqual([
      { reference: 'PL-1', amount: '350.00', status: 'PAID' },
    ]);
    expect(audits.rows).toHaveLength(1);
  });
});
