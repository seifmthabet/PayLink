import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { Role } from '../src/common/auth/roles.enum.js';
import { BillerAdapterFactory } from '../src/modules/biller-integration/application/biller-adapter.factory.js';
import { BILLER_ADAPTER_FACTORY } from '../src/modules/biller-integration/index.js';
import { WalletLedgerService } from '../src/modules/wallets/index.js';
import {
  FAKE_BILLER_CODE,
  FakeBillerAdapter,
} from './contracts/fake-biller.adapter.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

const METER_NUMBER = '12345678';
const TOTAL = '202.50';

interface Queryable {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[] }>;
}

/**
 * Hard case 8: a new biller is one `BillerAdapter` implementation plus one
 * registration line. The existing payment orchestrator resolves it through
 * `BillerAdapterFactory` with no biller-specific branching.
 */
describe('New biller extension through the existing orchestration flow (e2e, hard case 8)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let observer: Pool;
  let walletLedger: WalletLedgerService;

  let accountId: string;
  let token: string;

  const previousEnv: Record<string, string | undefined> = {};

  const setEnv = (key: string, value: string): void => {
    if (!(key in previousEnv)) previousEnv[key] = process.env[key];
    process.env[key] = value;
  };

  const rows = async <T extends Record<string, unknown>>(
    client: Queryable,
    text: string,
    values: unknown[] = [],
  ): Promise<T[]> => (await client.query<T>(text, values)).rows;

  beforeAll(async () => {
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });

    setEnv('DATABASE_URL', testDb.connectionUri);
    setEnv('RABBITMQ_URL', '');

    accountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email)
       VALUES ($1, 'customer', 'Fifth Biller Customer', $2)`,
      [accountId, `${accountId}@example.test`],
    );

    const biller = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.billers (code, name, protocol, is_active)
       VALUES ($1, 'Fifth Biller', 'REST_JSON', true)
       RETURNING id`,
      [FAKE_BILLER_CODE],
    );
    const billerId = biller.rows[0]!.id;

    const service = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.biller_services
         (biller_id, code, name, category, min_amount, max_amount, is_active)
       VALUES ($1, 'postpaid', 'Postpaid bill', 'ELECTRICITY', 5.00, 500.00, true)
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
      `INSERT INTO fees.fee_policies (biller_id, category, strategy_type, config, is_active)
       VALUES (NULL, 'ELECTRICITY', 'FIXED', '{"fee":"2.50"}'::jsonb, true)`,
    );

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(BILLER_ADAPTER_FACTORY)
      .useValue(new BillerAdapterFactory([new FakeBillerAdapter()]))
      .compile();

    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
    await app.init();
    await app.listen(0, '127.0.0.1');

    const tokenService = app.get(TokenService);
    walletLedger = app.get(WalletLedgerService);

    token = (
      await tokenService.issue(accountId, { claims: { role: Role.Customer } })
    ).accessToken;

    await walletLedger.createWalletForAccount(accountId);
    await walletLedger.topUpWithCard({
      accountId,
      amount: '1000.00',
      actorId: accountId,
      idempotencyKey: `seed-${accountId}`,
    });

    observer = new Pool({
      connectionString: testDb.connectionUri,
      max: 1,
    });
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      observer?.end().catch(() => undefined);
      await testDb?.stop();
      for (const [key, value] of Object.entries(previousEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('completes a payment through the existing orchestrator with only a new adapter registered', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/payments')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', `fifth-biller-${randomUUID()}`)
      .send({
        billerCode: FAKE_BILLER_CODE,
        serviceCode: 'postpaid',
        customerInputs: { meterNumber: METER_NUMBER },
      });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      billerCode: FAKE_BILLER_CODE,
      serviceCode: 'postpaid',
      amount: '200.00',
      fee: '2.50',
      total: TOTAL,
      currency: 'EGP',
      status: 'COMPLETED',
    });
    expect(response.body.billerReference).toMatch(/^FAKE-/);

    const paymentId = response.body.id as string;
    const paymentRows = await rows<{ status: string; biller_id: string }>(
      observer,
      `SELECT status, biller_id FROM payments.payment WHERE id = $1`,
      [paymentId],
    );
    expect(paymentRows).toEqual([
      { status: 'COMPLETED', biller_id: expect.any(String) },
    ]);

    const holdRows = await rows<{ status: string; amount: string }>(
      observer,
      `SELECT status, amount FROM wallet.holds WHERE payment_id = $1`,
      [paymentId],
    );
    expect(holdRows).toEqual([{ status: 'CAPTURED', amount: TOTAL }]);

    await expect(
      walletLedger.getWalletBalances(accountId),
    ).resolves.toMatchObject({
      available: '797.50',
      held: '0.00',
      total: '797.50',
    });

    expect(
      await rows(
        observer,
        `SELECT id FROM wallet.ledger_transactions WHERE reference = $1`,
        [`capture:${paymentId}`],
      ),
    ).toHaveLength(1);
  });
});
