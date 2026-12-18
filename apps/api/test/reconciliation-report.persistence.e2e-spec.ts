import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { Role } from '../src/common/auth/roles.enum.js';
import { ReconciliationReportService } from '../src/modules/reconciliation/index.js';
import { DrizzleSettlementFileStore } from '../src/modules/reconciliation/infrastructure/drizzle-settlement-file.store.js';
import { DrizzleAuditTransactionFactory } from '../src/modules/audit/infrastructure/drizzle-audit-transaction.factory.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

/**
 * Hard Case 7 + P2-47 (PostgreSQL):
 * A crafted settlement file lists a payment we hold as FAILED (and REFUNDED),
 * alongside matched, amount-mismatch, missing-at-biller, and missing-in-PayLink
 * entries. Asserts differences are detected, flagged for support, reviewable via
 * the support endpoints, and ZERO ledger entries or payment rows change.
 */
describe('Reconciliation matcher & difference report (PostgreSQL, Hard Case 7)', () => {
  let testDb: StartedPostgresTestDatabase;
  let app: INestApplication<App>;
  let previousDatabaseUrl: string | undefined;
  let reports: ReconciliationReportService;
  let supportToken: string;
  let customerToken: string;

  const billerId = randomUUID();
  const billerCode = 'ELECTROCO';
  const businessDate = '2026-12-12';
  const paymentTimestamp = new Date('2026-12-12T10:00:00.000Z');

  const customerWalletId = randomUUID();
  const clearingWalletId = randomUUID();
  const matchedPaymentId = randomUUID();
  const failedPaymentId = randomUUID();
  const refundedPaymentId = randomUUID();
  const amountMismatchPaymentId = randomUUID();
  const missingAtBillerPaymentId = randomUUID();

  beforeAll(async () => {
    previousDatabaseUrl = process.env.DATABASE_URL;
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });
    process.env.DATABASE_URL = testDb.connectionUri;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
    await app.init();

    reports = app.get(ReconciliationReportService);
    const tokens = app.get(TokenService);
    supportToken = (
      await tokens.issue(`support-${randomUUID()}`, {
        claims: { role: Role.Support },
      })
    ).accessToken;
    customerToken = (
      await tokens.issue(`customer-${randomUUID()}`, {
        claims: { role: Role.Customer },
      })
    ).accessToken;

    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role)
       VALUES ('cust-1', 'customer')`,
    );

    await testDb.pool.query(
      `INSERT INTO catalog.billers (id, code, name, protocol)
       VALUES ($1, $2, 'ElectroCo', 'REST_JSON')`,
      [billerId, billerCode],
    );

    await testDb.pool.query(
      `INSERT INTO payments.payment (
         id, reference, customer_id, paying_account_id, biller_id, amount, fee,
         commission, total, status, created_at, updated_at
       ) VALUES
         ($1, 'PL-REC-MATCHED', 'cust-1', 'cust-1', $6, '100.00', '0.00', '0.00', '100.00', 'COMPLETED', $7, $7),
         ($2, 'PL-REC-FAILED-LISTED', 'cust-1', 'cust-1', $6, '250.00', '0.00', '0.00', '250.00', 'FAILED', $7, $7),
         ($3, 'PL-REC-REFUNDED-LISTED', 'cust-1', 'cust-1', $6, '300.00', '0.00', '0.00', '300.00', 'REFUNDED', $7, $7),
         ($4, 'PL-REC-AMT-MISMATCH', 'cust-1', 'cust-1', $6, '150.00', '0.00', '0.00', '150.00', 'COMPLETED', $7, $7),
         ($5, 'PL-REC-MISSING-AT-BILLER', 'cust-1', 'cust-1', $6, '75.00', '0.00', '0.00', '75.00', 'COMPLETED', $7, $7)`,
      [
        matchedPaymentId,
        failedPaymentId,
        refundedPaymentId,
        amountMismatchPaymentId,
        missingAtBillerPaymentId,
        billerId,
        paymentTimestamp,
      ],
    );

    const connection = await testDb.pool.connect();
    try {
      await connection.query('BEGIN');
      await connection.query(
        `INSERT INTO wallet.wallets (id, system_key, wallet_type, currency)
         VALUES ($1, 'recon-e2e:customer', 'CUSTOMER', 'EGP'),
                ($2, 'recon-e2e:clearing', 'BILLER_CLEARING', 'EGP')`,
        [customerWalletId, clearingWalletId],
      );
      const txId = randomUUID();
      await connection.query(
        `INSERT INTO wallet.ledger_transactions (id, reference)
         VALUES ($1, 'recon-e2e-ledger-1')`,
        [txId],
      );
      await connection.query(
        `INSERT INTO wallet.ledger_entries (
           ledger_transaction_id, wallet_id, amount, payment_id
         ) VALUES ($1, $2, '-100.00', $4), ($1, $3, '100.00', $4)`,
        [txId, customerWalletId, clearingWalletId, matchedPaymentId],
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
      billerCode,
      businessDate,
      fileName: 'electroco-2026-12-12.csv',
      sha256: 'c'.repeat(64),
      content: 'crafted settlement file',
      items: [
        {
          reference: 'PL-REC-MATCHED',
          billerReference: 'ELC-1',
          accountReference: '1001',
          amount: '100.00',
          status: 'PAID',
          settledAt: paymentTimestamp.toISOString(),
        },
        {
          reference: 'PL-REC-FAILED-LISTED',
          billerReference: 'ELC-2',
          accountReference: '1002',
          amount: '250.00',
          status: 'PAID',
          settledAt: paymentTimestamp.toISOString(),
        },
        {
          reference: 'PL-REC-REFUNDED-LISTED',
          billerReference: 'ELC-3',
          accountReference: '1003',
          amount: '300.00',
          status: 'PAID',
          settledAt: paymentTimestamp.toISOString(),
        },
        {
          reference: 'PL-REC-AMT-MISMATCH',
          billerReference: 'ELC-4',
          accountReference: '1004',
          amount: '175.00',
          status: 'PAID',
          settledAt: paymentTimestamp.toISOString(),
        },
        {
          reference: 'PL-REC-MISSING-IN-PAYLINK',
          billerReference: 'ELC-5',
          accountReference: '1005',
          amount: '50.00',
          status: 'PAID',
          settledAt: paymentTimestamp.toISOString(),
        },
      ],
    });
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      if (previousDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = previousDatabaseUrl;
      }
      await testDb?.stop();
    }
  });

  it('flags differences including failed-but-listed without changing any ledger or payment rows', async () => {
    const ledgerBefore = await testDb.pool.query(
      'SELECT id, wallet_id, amount, bucket, entry_type, payment_id FROM wallet.ledger_entries ORDER BY id',
    );
    const paymentsBefore = await testDb.pool.query(
      'SELECT id, status, amount, version FROM payments.payment ORDER BY id',
    );

    const report = await reports.reconcileDate(businessDate);
    expect(report.summary).toEqual({
      totalCompared: 6,
      matched: 1,
      differences: 5,
      statusMismatch: 2,
      amountMismatch: 1,
      missingAtBiller: 1,
      missingInPayLink: 1,
      supportFlagged: 2,
      failedButListed: 2,
    });

    // Re-running reconciliation is idempotent.
    await reports.reconcileDate(businessDate);

    // Support endpoints expose the report and persisted difference review workflow.
    await request(app.getHttpServer())
      .get(`/v1/support/reconciliation/reports/${businessDate}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);

    const reportRes = await request(app.getHttpServer())
      .get(`/v1/support/reconciliation/reports/${businessDate}`)
      .set('Authorization', `Bearer ${supportToken}`)
      .expect(200);
    expect(reportRes.body.summary).toEqual(report.summary);

    const listRes = await request(app.getHttpServer())
      .get('/v1/support/reconciliation/items?status=unreviewed')
      .set('Authorization', `Bearer ${supportToken}`)
      .expect(200);

    expect(listRes.body.data).toHaveLength(5);
    const failedListedItem = (
      listRes.body.data as Array<{
        id: string;
        paymentReference: string;
        differenceType: string;
        supportFlagged: boolean;
        failedButListed: boolean;
        status: string;
      }>
    ).find((item) => item.paymentReference === 'PL-REC-FAILED-LISTED');

    expect(failedListedItem).toMatchObject({
      paymentReference: 'PL-REC-FAILED-LISTED',
      differenceType: 'status_mismatch',
      supportFlagged: true,
      failedButListed: true,
      status: 'unreviewed',
    });

    const patchRes = await request(app.getHttpServer())
      .patch(`/v1/support/reconciliation/items/${failedListedItem!.id}`)
      .set('Authorization', `Bearer ${supportToken}`)
      .send({
        status: 'reviewed',
        notes: 'Escalated to biller operations (Hard Case 7).',
      })
      .expect(200);

    expect(patchRes.body).toMatchObject({
      id: failedListedItem!.id,
      status: 'reviewed',
      notes: 'Escalated to biller operations (Hard Case 7).',
    });

    const ledgerAfter = await testDb.pool.query(
      'SELECT id, wallet_id, amount, bucket, entry_type, payment_id FROM wallet.ledger_entries ORDER BY id',
    );
    const paymentsAfter = await testDb.pool.query(
      'SELECT id, status, amount, version FROM payments.payment ORDER BY id',
    );

    expect(ledgerAfter.rows).toEqual(ledgerBefore.rows);
    expect(paymentsAfter.rows).toEqual(paymentsBefore.rows);
  });
});
