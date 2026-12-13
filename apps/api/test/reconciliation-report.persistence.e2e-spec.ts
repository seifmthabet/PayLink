import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DrizzleAuditTransactionFactory } from '../src/modules/audit/infrastructure/drizzle-audit-transaction.factory.js';
import { DrizzleCatalogQuery } from '../src/modules/biller-catalog/infrastructure/drizzle-catalog-query.js';
import { DrizzlePaymentReconciliationReadAdapter } from '../src/modules/payments/infrastructure/drizzle-payment-reconciliation-read.adapter.js';
import { ReconciliationReportService } from '../src/modules/reconciliation/application/reconciliation-report.service.js';
import { DrizzleSettlementFileStore } from '../src/modules/reconciliation/infrastructure/drizzle-settlement-file.store.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

describe('reconciliation report (PostgreSQL)', () => {
  let testDb: StartedPostgresTestDatabase;
  let reports: ReconciliationReportService;

  beforeAll(async () => {
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });
    const fileStore = new DrizzleSettlementFileStore(
      testDb.db,
      new DrizzleAuditTransactionFactory(),
    );
    reports = new ReconciliationReportService(
      fileStore,
      new DrizzlePaymentReconciliationReadAdapter(testDb.db),
      new DrizzleCatalogQuery(testDb.db),
      'UTC',
    );
  });

  afterAll(async () => testDb?.stop());

  it('reports the settlement outcome without changing payment or ledger entries', async () => {
    const billerId = randomUUID();
    const paymentId = randomUUID();
    const customerWalletId = randomUUID();
    const clearingWalletId = randomUUID();
    const ledgerTransactionId = randomUUID();
    const reportDate = '2026-12-12';
    const settledAt = new Date('2026-12-12T10:00:00.000Z');

    await testDb.pool.query(
      `INSERT INTO catalog.billers (id, code, name, protocol)
       VALUES ($1, 'AQUACO', 'AquaCo', 'REST_JSON')`,
      [billerId],
    );
    await testDb.pool.query(
      `INSERT INTO payments.payment (
         id, reference, customer_id, biller_id, amount, fee, commission, total,
         status, created_at, updated_at
       ) VALUES ($1, 'PL-REPORT-1', 'customer-test', $2, '100.00', '0.00',
         '0.00', '100.00', 'COMPLETED', $3, $3)`,
      [paymentId, billerId, settledAt],
    );

    const connection = await testDb.pool.connect();
    try {
      await connection.query('BEGIN');
      await connection.query(
        `INSERT INTO wallet.wallets (id, system_key, wallet_type, currency)
         VALUES ($1, 'reconciliation-test:customer', 'CUSTOMER', 'EGP'),
                ($2, 'reconciliation-test:clearing', 'BILLER_CLEARING', 'EGP')`,
        [customerWalletId, clearingWalletId],
      );
      await connection.query(
        `INSERT INTO wallet.ledger_transactions (id, reference)
         VALUES ($1, 'reconciliation-report-ledger-test')`,
        [ledgerTransactionId],
      );
      await connection.query(
        `INSERT INTO wallet.ledger_entries (
           ledger_transaction_id, wallet_id, amount, payment_id
         ) VALUES ($1, $2, '-100.00', $3), ($1, $4, '100.00', $3)`,
        [ledgerTransactionId, customerWalletId, paymentId, clearingWalletId],
      );
      await connection.query('COMMIT');
    } catch (error) {
      await connection.query('ROLLBACK');
      throw error;
    } finally {
      connection.release();
    }

    const fileStore = new DrizzleSettlementFileStore(
      testDb.db,
      new DrizzleAuditTransactionFactory(),
    );
    await fileStore.ingest({
      billerCode: 'AQUACO',
      businessDate: reportDate,
      fileName: 'aqua-2026-12-12.csv',
      sha256: 'b'.repeat(64),
      content: 'settlement source',
      items: [
        {
          reference: 'PL-REPORT-1',
          billerReference: 'AQUA-1',
          accountReference: 'account-1',
          amount: '100.00',
          status: 'PAID',
          settledAt: settledAt.toISOString(),
        },
      ],
    });

    const ledgerBefore = await testDb.pool.query(
      `SELECT id, wallet_id, amount, bucket, entry_type, payment_id
       FROM wallet.ledger_entries WHERE payment_id = $1 ORDER BY id`,
      [paymentId],
    );
    const paymentBefore = await testDb.pool.query(
      'SELECT status, amount FROM payments.payment WHERE id = $1',
      [paymentId],
    );

    const report = await reports.execute(reportDate);

    const ledgerAfter = await testDb.pool.query(
      `SELECT id, wallet_id, amount, bucket, entry_type, payment_id
       FROM wallet.ledger_entries WHERE payment_id = $1 ORDER BY id`,
      [paymentId],
    );
    const paymentAfter = await testDb.pool.query(
      'SELECT status, amount FROM payments.payment WHERE id = $1',
      [paymentId],
    );

    expect(report.billers[0]?.matches[0]).toMatchObject({
      reference: 'PL-REPORT-1',
      classification: 'MATCHED',
      differences: [],
      supportFlagged: false,
    });
    expect(ledgerAfter.rows).toEqual(ledgerBefore.rows);
    expect(paymentAfter.rows).toEqual(paymentBefore.rows);
  });

  it('flags a paid settlement item for a FAILED payment without moving money', async () => {
    const billerId = randomUUID();
    const paymentId = randomUUID();
    const customerWalletId = randomUUID();
    const clearingWalletId = randomUUID();
    const ledgerTransactionId = randomUUID();
    const reference = 'PL-FAILED-LISTED';
    const reportDate = '2026-12-13';
    const settledAt = new Date('2026-12-13T10:00:00.000Z');

    await testDb.pool.query(
      `INSERT INTO catalog.billers (id, code, name, protocol)
       VALUES ($1, 'TOPUPNET', 'TopUpNet', 'REST_JSON')`,
      [billerId],
    );
    await testDb.pool.query(
      `INSERT INTO payments.payment (
         id, reference, customer_id, biller_id, amount, fee, commission, total,
         status, created_at, updated_at
       ) VALUES ($1, $2, 'customer-failed-test', $3, '25.00', '0.00',
         '0.00', '25.00', 'FAILED', $4, $4)`,
      [paymentId, reference, billerId, settledAt],
    );

    const connection = await testDb.pool.connect();
    try {
      await connection.query('BEGIN');
      await connection.query(
        `INSERT INTO wallet.wallets (id, system_key, wallet_type, currency)
         VALUES ($1, 'reconciliation-failed:customer', 'CUSTOMER', 'EGP'),
                ($2, 'reconciliation-failed:clearing', 'BILLER_CLEARING', 'EGP')`,
        [customerWalletId, clearingWalletId],
      );
      await connection.query(
        `INSERT INTO wallet.ledger_transactions (id, reference)
         VALUES ($1, 'reconciliation-failed-existing-ledger')`,
        [ledgerTransactionId],
      );
      await connection.query(
        `INSERT INTO wallet.ledger_entries (
           ledger_transaction_id, wallet_id, amount, payment_id
         ) VALUES ($1, $2, '-25.00', $3), ($1, $4, '25.00', $3)`,
        [ledgerTransactionId, customerWalletId, paymentId, clearingWalletId],
      );
      await connection.query('COMMIT');
    } catch (error) {
      await connection.query('ROLLBACK');
      throw error;
    } finally {
      connection.release();
    }

    const fileStore = new DrizzleSettlementFileStore(
      testDb.db,
      new DrizzleAuditTransactionFactory(),
    );
    await fileStore.ingest({
      billerCode: 'TOPUPNET',
      businessDate: reportDate,
      fileName: 'topupnet-2026-12-13.csv',
      sha256: 'c'.repeat(64),
      content: 'crafted paid row for failed payment',
      items: [
        {
          reference,
          billerReference: 'TN-FAILED-1',
          accountReference: 'account-failed-1',
          amount: '25.00',
          status: 'PAID',
          settledAt: settledAt.toISOString(),
        },
      ],
    });

    const ledgerBefore = await testDb.pool.query(
      `SELECT id, wallet_id, amount, bucket, entry_type, payment_id
       FROM wallet.ledger_entries WHERE payment_id = $1 ORDER BY id`,
      [paymentId],
    );
    const paymentBefore = await testDb.pool.query(
      'SELECT status, amount, version, updated_at FROM payments.payment WHERE id = $1',
      [paymentId],
    );

    const report = await reports.execute(reportDate);

    const ledgerAfter = await testDb.pool.query(
      `SELECT id, wallet_id, amount, bucket, entry_type, payment_id
       FROM wallet.ledger_entries WHERE payment_id = $1 ORDER BY id`,
      [paymentId],
    );
    const paymentAfter = await testDb.pool.query(
      'SELECT status, amount, version, updated_at FROM payments.payment WHERE id = $1',
      [paymentId],
    );

    const flaggedPayment = report.billers
      .find((biller) => biller.billerCode === 'TOPUPNET')
      ?.matches.find((match) => match.reference === reference);
    expect(flaggedPayment).toMatchObject({
      reference,
      classification: 'DIFFERENCE',
      settlementStatus: 'PAID',
      paymentStatus: 'FAILED',
      differences: ['STATUS_MISMATCH', 'FAILED_BUT_LISTED'],
      supportFlagged: true,
    });
    expect(ledgerAfter.rows).toEqual(ledgerBefore.rows);
    expect(paymentAfter.rows).toEqual(paymentBefore.rows);
  });
});
