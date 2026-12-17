import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import { Money } from '@repo/shared-kernel';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { Role } from '../src/common/auth/roles.enum.js';
import {
  BILLER_ADAPTER_FACTORY,
  type BillerAdapter,
} from '../src/modules/biller-integration/index.js';
import { WalletLedgerService } from '../src/modules/wallets/index.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

const METER_NUMBER = '12345678';

describe('concurrent payments from the same wallet (PostgreSQL)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let walletLedger: WalletLedgerService;
  let token: string;
  let accountId: string;
  let walletId: string;

  const previousDatabaseUrl = process.env.DATABASE_URL;
  const previousJwtSecret = process.env.JWT_SECRET;

  beforeAll(async () => {
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });
    process.env.DATABASE_URL = testDb.connectionUri;
    process.env.JWT_SECRET ??= randomBytes(32).toString('hex');

    accountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email)
       VALUES ($1, 'customer', 'Concurrent Payment Customer', $2)`,
      [accountId, `${accountId}@example.test`],
    );

    const biller = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.billers (code, name, protocol, is_active)
       VALUES ('ELECTROCO', 'ElectroCo', 'REST_JSON', true)
       RETURNING id`,
    );
    const billerId = biller.rows[0]!.id;
    const service = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.biller_services
         (biller_id, code, name, category, min_amount, max_amount, is_active)
       VALUES ($1, 'postpaid', 'Postpaid electricity', 'ELECTRICITY', 5.00, 500.00, true)
       RETURNING id`,
      [billerId],
    );
    const serviceId = service.rows[0]!.id;
    await testDb.pool.query(
      `INSERT INTO catalog.input_fields
         (service_id, name, label, validation_regex, is_required, is_active)
       VALUES ($1, 'meterNumber', 'Meter number', '^\\d{8}$', true, true)`,
      [serviceId],
    );
    await testDb.pool.query(
      `INSERT INTO fees.fee_policies
         (biller_id, category, strategy_type, config, is_active)
       VALUES (NULL, 'ELECTRICITY', 'FIXED', '{"fee":"2.50"}'::jsonb, true)`,
    );

    const adapter: BillerAdapter = {
      code: 'ELECTROCO',
      capabilities: { liveInquiry: true, asyncPayments: false },
      async inquire() {
        return {
          status: 'FOUND',
          amountDue: new Money('77.50', 'EGP'),
        };
      },
      async pay() {
        return { status: 'TIMEOUT' };
      },
      async queryStatus() {
        return { status: 'TIMEOUT' };
      },
    };
    const adapterFactory = {
      forCode(code: string) {
        if (code !== 'ELECTROCO') {
          throw new Error(`Unexpected biller code "${code}".`);
        }
        return adapter;
      },
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(BILLER_ADAPTER_FACTORY)
      .useValue(adapterFactory)
      .compile();

    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
    await app.init();

    const tokenService = app.get(TokenService);
    walletLedger = app.get(WalletLedgerService);
    token = (
      await tokenService.issue(accountId, {
        claims: { role: Role.Customer },
      })
    ).accessToken;

    walletId = (await walletLedger.createWalletForAccount(accountId)).id;
    await walletLedger.topUpWithCard({
      accountId,
      amount: '100.00',
      actorId: accountId,
      idempotencyKey: `seed-${accountId}`,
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

      if (previousJwtSecret === undefined) {
        delete process.env.JWT_SECRET;
      } else {
        process.env.JWT_SECRET = previousJwtSecret;
      }

      await testDb?.stop();
    }
  });

  it('accepts exactly one 80 EGP payment and rejects the other without overdraw', async () => {
    const requestBody = {
      billerCode: 'ELECTROCO',
      serviceCode: 'postpaid',
      customerInputs: { meterNumber: METER_NUMBER },
      inquiryId: randomUUID(),
    };
    const postPayment = (idempotencyKey: string) =>
      request(app.getHttpServer())
        .post('/v1/payments')
        .set('Authorization', `Bearer ${token}`)
        .set('Idempotency-Key', idempotencyKey)
        .send(requestBody);

    const responses = await Promise.all([
      postPayment(`concurrent-a-${randomUUID()}`),
      postPayment(`concurrent-b-${randomUUID()}`),
    ]);

    expect(
      responses.map(({ status }) => status).sort((left, right) => left - right),
    ).toEqual([202, 422]);
    const accepted = responses.find(({ status }) => status === 202);
    const rejected = responses.find(({ status }) => status === 422);
    expect(accepted?.body).toMatchObject({
      amount: '77.50',
      fee: '2.50',
      total: '80.00',
      status: 'UNKNOWN',
    });
    expect(rejected?.body).toMatchObject({
      code: 'INSUFFICIENT_FUNDS',
    });

    const payments = await testDb.pool.query<{
      id: string;
      status: string;
      version: string;
      total: string;
    }>(
      `SELECT id, status, version, total
       FROM payments.payment
       WHERE customer_id = $1
       ORDER BY status`,
      [accountId],
    );
    expect(payments.rows).toHaveLength(2);
    expect(payments.rows.map(({ status }) => status)).toEqual([
      'REJECTED',
      'UNKNOWN',
    ]);
    expect(payments.rows.map(({ total }) => total)).toEqual(['80.00', '80.00']);
    expect(payments.rows.map(({ version }) => version)).toEqual(['1', '3']);

    const winner = payments.rows.find(({ status }) => status === 'UNKNOWN')!;
    const loser = payments.rows.find(({ status }) => status === 'REJECTED')!;
    const winnerHistory = await testDb.pool.query<{
      to_status: string;
      trigger_event: string;
    }>(
      `SELECT to_status, trigger_event
       FROM payments.payment_history
       WHERE payment_id = $1
       ORDER BY payment_version`,
      [winner.id],
    );
    expect(winnerHistory.rows).toEqual([
      {
        to_status: 'FUNDS_HELD',
        trigger_event: 'FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE',
      },
      {
        to_status: 'SENT_TO_BILLER',
        trigger_event: 'REQUEST_SENT_TO_BILLER',
      },
      { to_status: 'UNKNOWN', trigger_event: 'BILLER_TIMEOUT' },
    ]);
    const loserHistory = await testDb.pool.query<{
      to_status: string;
      trigger_event: string;
    }>(
      `SELECT to_status, trigger_event
       FROM payments.payment_history
       WHERE payment_id = $1
       ORDER BY payment_version`,
      [loser.id],
    );
    expect(loserHistory.rows).toEqual([
      {
        to_status: 'REJECTED',
        trigger_event: 'FRAUD_CHECK_FAILED_OR_FUNDS_INSUFFICIENT',
      },
    ]);

    const holds = await testDb.pool.query<{
      id: string;
      payment_id: string;
      amount: string;
      status: string;
    }>(
      `SELECT id, payment_id, amount, status
       FROM wallet.holds
       WHERE wallet_id = $1`,
      [walletId],
    );
    expect(holds.rows).toEqual([
      {
        id: expect.any(String),
        payment_id: winner.id,
        amount: '80.00',
        status: 'ACTIVE',
      },
    ]);

    const holdEntries = await testDb.pool.query<{
      amount: string;
      bucket: string;
      entry_type: string;
    }>(
      `SELECT le.amount, le.bucket, le.entry_type
       FROM wallet.ledger_entries le
       JOIN wallet.ledger_transactions lt ON lt.id = le.ledger_transaction_id
       WHERE lt.reference = $1
       ORDER BY le.bucket`,
      [`hold:${winner.id}`],
    );
    expect(holdEntries.rows).toEqual([
      { amount: '-80.00', bucket: 'AVAILABLE', entry_type: 'HOLD' },
      { amount: '80.00', bucket: 'HELD', entry_type: 'HOLD' },
    ]);
    expect(
      holdEntries.rows.reduce((sum, entry) => sum + Number(entry.amount), 0),
    ).toBe(0);

    const holdTransactions = await testDb.pool.query(
      `SELECT id FROM wallet.ledger_transactions WHERE reference = $1`,
      [`hold:${winner.id}`],
    );
    expect(holdTransactions.rows).toHaveLength(1);

    const topupTransactions = await testDb.pool.query(
      `SELECT id FROM wallet.ledger_transactions WHERE reference = $1`,
      [`topup:card:${accountId}:seed-${accountId}`],
    );
    expect(topupTransactions.rows).toHaveLength(1);
    const topupEntries = await testDb.pool.query<{
      amount: string;
      bucket: string;
      entry_type: string;
    }>(
      `SELECT le.amount, le.bucket, le.entry_type
       FROM wallet.ledger_entries le
       JOIN wallet.ledger_transactions lt ON lt.id = le.ledger_transaction_id
       WHERE lt.reference = $1
       ORDER BY le.amount::numeric`,
      [`topup:card:${accountId}:seed-${accountId}`],
    );
    expect(topupEntries.rows).toEqual([
      { amount: '-100.00', bucket: 'AVAILABLE', entry_type: 'TOPUP' },
      { amount: '100.00', bucket: 'AVAILABLE', entry_type: 'TOPUP' },
    ]);
    expect(
      topupEntries.rows.reduce((sum, entry) => sum + Number(entry.amount), 0),
    ).toBe(0);

    const holdAudits = await testDb.pool.query(
      `SELECT id FROM audit.audit_log
       WHERE action = 'wallet.hold.succeeded' AND correlation_id = $1`,
      [winner.id],
    );
    expect(holdAudits.rows).toHaveLength(1);

    await expect(
      walletLedger.getWalletBalances(accountId),
    ).resolves.toMatchObject({
      available: '20.00',
      held: '80.00',
      total: '100.00',
    });

    const balance = await testDb.pool.query<{
      available: string;
      held: string;
      total: string;
    }>(
      `SELECT
         coalesce(sum(amount) FILTER (WHERE bucket = 'AVAILABLE'), 0)::numeric(19,2) AS available,
         coalesce(sum(amount) FILTER (WHERE bucket = 'HELD'), 0)::numeric(19,2) AS held,
         coalesce(sum(amount), 0)::numeric(19,2) AS total
       FROM wallet.ledger_entries
       WHERE wallet_id = $1`,
      [walletId],
    );
    expect(balance.rows).toEqual([
      { available: '20.00', held: '80.00', total: '100.00' },
    ]);
    expect(Number(balance.rows[0]!.available)).toBeGreaterThanOrEqual(0);
    expect(Number(balance.rows[0]!.held)).toBeLessThanOrEqual(100);
  });
});
