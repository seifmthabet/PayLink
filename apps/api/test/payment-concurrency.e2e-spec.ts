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
import { WalletLedgerService } from '../src/modules/wallets/index.js';
import {
  createMockBillers,
  type MockBillersInstance,
} from '../../mock-billers/src/app.js';
import { loadConfig } from '../../mock-billers/src/config.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

const METER_NUMBER = '10000001';
const TOTAL = '352.50';

interface Queryable {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[] }>;
}

async function createMockElectroCo(): Promise<MockBillersInstance> {
  return createMockBillers(
    loadConfig({
      ...process.env,
      CONTROL_PORT: '0',
      ELECTROCO_PORT: '0',
      AQUACO_PORT: '0',
      TOPUPNET_PORT: '0',
      NETCO_PORT: 'off',
      BIND_HOST: '127.0.0.1',
      DB_PATH: ':memory:',
      SEED_ON_START: 'true',
      BILL_MODE: 'reusable',
      DELAY_SCALE: '1',
      AQUACO_MIN_DELAY_MS: '0',
      AQUACO_MAX_DELAY_MS: '0',
      ELECTROCO_DELAY_MS: '0',
      TOPUPNET_CALLBACK_DELAY_MS: '0',
      TOPUPNET_CALLBACK_RETRIES_MS: '0',
      NETCO_RESULT_DELAY_MS: '0',
      REQUEST_LOG: 'all',
    }),
  );
}

describe('Concurrent payments on one wallet (e2e, hard case 4)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let observer: Pool;
  let mock: MockBillersInstance;
  let walletLedger: WalletLedgerService;

  let accountId: string;
  let walletId: string;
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

  const postPayment = (body: unknown, idempotencyKey: string) =>
    request(app.getHttpServer())
      .post('/v1/payments')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', idempotencyKey)
      .send(body as object);

  beforeAll(async () => {
    mock = await createMockElectroCo();
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });

    setEnv('DATABASE_URL', testDb.connectionUri);
    setEnv('ELECTROCO_BASE_URL', `http://127.0.0.1:${mock.ports.electroco}`);
    setEnv('ELECTROCO_API_VERSION', 'v1');
    setEnv('ELECTROCO_TIMEOUT_MS', '10000');
    setEnv('AQUACO_BASE_URL', `http://127.0.0.1:${mock.ports.aquaco}`);
    setEnv('TOPUPNET_BASE_URL', `http://127.0.0.1:${mock.ports.topupnet}`);
    setEnv('RABBITMQ_URL', '');

    accountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email)
       VALUES ($1, 'customer', 'Concurrency Customer', $2)`,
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
      `INSERT INTO fees.fee_policies (biller_id, category, strategy_type, config, is_active)
       VALUES (NULL, 'ELECTRICITY', 'FIXED', '{"fee":"2.50"}'::jsonb, true)`,
    );

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
    await app.init();
    await app.listen(0, '127.0.0.1');

    const tokenService = app.get(TokenService);
    walletLedger = app.get(WalletLedgerService);

    token = (
      await tokenService.issue(accountId, { claims: { role: Role.Customer } })
    ).accessToken;

    const wallet = await walletLedger.createWalletForAccount(accountId);
    walletId = wallet.id;
    // The balance covers exactly one payment.
    await walletLedger.topUpWithCard({
      accountId,
      amount: TOTAL,
      actorId: accountId,
      idempotencyKey: `seed-${accountId}`,
    });

    observer = new Pool({
      connectionString: testDb.connectionUri,
      max: 1,
    });

    // Keep the winning request at the biller for a moment so both requests
    // contend for the same wallet balance while it is held.
    const behaviorResponse = await fetch(
      `http://127.0.0.1:${mock.ports.control}/__control/behaviors`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          biller: 'ELECTROCO',
          operation: 'pay',
          account_ref: METER_NUMBER,
          delay_mode: 'before',
          delay_ms: 800,
          remaining: 2,
        }),
      },
    );
    expect(behaviorResponse.status).toBe(201);
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      observer?.end().catch(() => undefined);
      try {
        await mock?.close();
      } finally {
        await testDb?.stop();
        for (const [key, value] of Object.entries(previousEnv)) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    }
  });

  it('lets exactly one concurrent payment proceed and rejects the other with insufficient funds, never overdrawing the wallet', async () => {
    await expect(walletLedger.getWalletBalances(accountId)).resolves.toMatchObject(
      { available: TOTAL, held: '0.00', total: TOTAL },
    );

    const body = {
      billerCode: 'ELECTROCO',
      serviceCode: 'postpaid',
      customerInputs: { meterNumber: METER_NUMBER },
    };

    const responses = await Promise.all([
      postPayment(body, `concurrent-a-${randomUUID()}`),
      postPayment(body, `concurrent-b-${randomUUID()}`),
    ]);

    const successes = responses.filter((response) => response.status === 200);
    const rejections = responses.filter((response) => response.status === 422);
    expect(successes).toHaveLength(1);
    expect(rejections).toHaveLength(1);

    expect(successes[0]!.body).toMatchObject({
      billerCode: 'ELECTROCO',
      serviceCode: 'postpaid',
      amount: '350.00',
      fee: '2.50',
      total: TOTAL,
      currency: 'EGP',
      status: 'COMPLETED',
    });
    expect(rejections[0]!.body).toMatchObject({
      code: 'INSUFFICIENT_FUNDS',
      statusCode: 422,
    });

    const winnerId = successes[0]!.body.id as string;

    const paymentRows = await rows<{ id: string; status: string }>(
      observer,
      `SELECT id, status FROM payments.payment WHERE customer_id = $1`,
      [accountId],
    );
    expect(paymentRows).toEqual([{ id: winnerId, status: 'COMPLETED' }]);

    const holdRows = await rows<{ status: string; amount: string }>(
      observer,
      `SELECT status, amount FROM wallet.holds WHERE payment_id = $1`,
      [winnerId],
    );
    expect(holdRows).toEqual([{ status: 'CAPTURED', amount: TOTAL }]);

    await expect(walletLedger.getWalletBalances(accountId)).resolves.toMatchObject(
      { available: '0.00', held: '0.00', total: '0.00' },
    );

    const negativeBalances = await rows<{ bucket: string; balance: string }>(
      observer,
      `SELECT bucket, sum(amount)::numeric(19,2) AS balance
       FROM wallet.ledger_entries
       WHERE wallet_id = $1
       GROUP BY bucket`,
      [walletId],
    );
    for (const row of negativeBalances) {
      expect(Number(row.balance)).toBeGreaterThanOrEqual(0);
    }

    const mockPayments = mock.db
      .prepare(
        `SELECT count(*) AS count FROM payments
         WHERE biller = 'ELECTROCO' AND account_ref = ?`,
      )
      .get(METER_NUMBER) as { count: number };
    expect(mockPayments).toEqual({ count: 1 });

    const payRequests = mock.db
      .prepare(
        `SELECT count(*) AS count FROM request_log
         WHERE biller = 'ELECTROCO' AND path = '/v1/payments'`,
      )
      .get() as { count: number };
    expect(payRequests).toEqual({ count: 1 });
  });
});
