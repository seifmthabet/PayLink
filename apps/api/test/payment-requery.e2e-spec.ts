import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import { QUEUES } from '@repo/contracts';
import { connect, type Channel, type ChannelModel } from 'amqplib';
import { Pool } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { Role } from '../src/common/auth/roles.enum.js';
import { WalletLedgerService } from '../src/modules/wallets/index.js';
import { delayQueueName } from '../src/messaging/rabbitmq.topology.js';
import {
  createMockBillers,
  type MockBillersInstance,
} from '../../mock-billers/src/app.js';
import { loadConfig } from '../../mock-billers/src/config.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';
import {
  startRabbitMqTestBroker,
  type StartedRabbitMqTestBroker,
} from './helpers/rabbitmq-testcontainer.js';

const ADAPTER_TIMEOUT_MS = 2_000;
const MOCK_DELAY_MS = 3_000;
const REQUERY_DELAYS_SECONDS = [1, 2, 3] as const;
const METER_NUMBER = '10000001';

interface Queryable {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[] }>;
}

async function waitFor<T>(
  predicate: () => Promise<T | undefined> | T | undefined,
  timeoutMs = 15_000,
  intervalMs = 50,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await predicate();
    if (value !== undefined) {
      return value;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, intervalMs));
  }
  throw new Error(`Timed out waiting after ${timeoutMs}ms`);
}

async function createMockElectroCo(): Promise<MockBillersInstance> {
  const config = loadConfig({
    ...process.env,
    CONTROL_PORT: '0',
    ELECTROCO_PORT: '0',
    AQUACO_PORT: '0',
    TOPUPNET_PORT: '0',
    NETCO_PORT: 'off',
    BIND_HOST: '127.0.0.1',
    DB_PATH: ':memory:',
    SEED_ON_START: 'true',
    BILL_MODE: 'consumable',
    DELAY_SCALE: '1',
    AQUACO_MIN_DELAY_MS: '0',
    AQUACO_MAX_DELAY_MS: '0',
    ELECTROCO_DELAY_MS: '0',
    TOPUPNET_CALLBACK_DELAY_MS: '0',
    TOPUPNET_CALLBACK_RETRIES_MS: '0',
    NETCO_RESULT_DELAY_MS: '0',
    REQUEST_LOG: 'all',
  });
  return createMockBillers(config);
}

interface RequeryStack {
  app: INestApplication<App>;
  testDb: StartedPostgresTestDatabase;
  broker: StartedRabbitMqTestBroker;
  mock: MockBillersInstance;
  observer: Pool;
  verifierConnection: ChannelModel;
  verifierChannel: Channel;
  accountId: string;
  walletId: string;
  token: string;
  stop(): Promise<void>;
}

async function startStack(): Promise<RequeryStack> {
  const previousEnv: Record<string, string | undefined> = {
    DATABASE_URL: process.env.DATABASE_URL,
    RABBITMQ_URL: process.env.RABBITMQ_URL,
    JWT_SECRET: process.env.JWT_SECRET,
    ELECTROCO_BASE_URL: process.env.ELECTROCO_BASE_URL,
    ELECTROCO_API_VERSION: process.env.ELECTROCO_API_VERSION,
    ELECTROCO_TIMEOUT_MS: process.env.ELECTROCO_TIMEOUT_MS,
    AQUACO_BASE_URL: process.env.AQUACO_BASE_URL,
    TOPUPNET_BASE_URL: process.env.TOPUPNET_BASE_URL,
    PAYMENT_REQUERY_DELAYS_SECONDS:
      process.env.PAYMENT_REQUERY_DELAYS_SECONDS,
  };

  const restoreEnv = (): void => {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };

  let mock: MockBillersInstance | undefined;
  let testDb: StartedPostgresTestDatabase | undefined;
  let broker: StartedRabbitMqTestBroker | undefined;
  let app: INestApplication<App> | undefined;
  let observer: Pool | undefined;
  let verifierConnection: ChannelModel | undefined;
  let verifierChannel: Channel | undefined;

  try {
    mock = await createMockElectroCo();
    [testDb, broker] = await Promise.all([
      startPostgresTestDatabase({
        migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
      }),
      startRabbitMqTestBroker(),
    ]);

    process.env.DATABASE_URL = testDb.connectionUri;
    process.env.RABBITMQ_URL = broker.amqpUrl;
    process.env.JWT_SECRET ??= randomUUID().replaceAll('-', '');
    process.env.ELECTROCO_BASE_URL = `http://127.0.0.1:${mock.ports.electroco}`;
    process.env.ELECTROCO_API_VERSION = 'v1';
    process.env.ELECTROCO_TIMEOUT_MS = String(ADAPTER_TIMEOUT_MS);
    process.env.AQUACO_BASE_URL = `http://127.0.0.1:${mock.ports.aquaco}`;
    process.env.TOPUPNET_BASE_URL = `http://127.0.0.1:${mock.ports.topupnet}`;
    process.env.PAYMENT_REQUERY_DELAYS_SECONDS =
      REQUERY_DELAYS_SECONDS.join(',');

    const accountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email)
       VALUES ($1, 'customer', 'Requery Customer', $2)`,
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
    const walletLedger = app.get(WalletLedgerService);
    const token = (
      await tokenService.issue(accountId, { claims: { role: Role.Customer } })
    ).accessToken;

    const wallet = await walletLedger.createWalletForAccount(accountId);
    await walletLedger.topUpWithCard({
      accountId,
      amount: '1000.00',
      actorId: accountId,
      idempotencyKey: `seed-${accountId}`,
    });

    observer = new Pool({ connectionString: testDb.connectionUri, max: 2 });
    verifierConnection = await connect(broker.amqpUrl);
    verifierChannel = await verifierConnection.createChannel();

    return {
      app,
      testDb,
      broker,
      mock,
      observer,
      verifierConnection,
      verifierChannel,
      accountId,
      walletId: wallet.id,
      token,
      stop: async () => {
        try {
          await verifierChannel?.close();
        } finally {
          try {
            await verifierConnection?.close();
          } finally {
            try {
              await app?.close();
            } finally {
              observer?.end().catch(() => undefined);
              try {
                await mock?.close();
              } finally {
                try {
                  await broker?.stop();
                } finally {
                  await testDb?.stop();
                  restoreEnv();
                }
              }
            }
          }
        }
      },
    };
  } catch (error) {
    restoreEnv();
    throw error;
  }
}

const rows = async <T extends Record<string, unknown>>(
  client: Queryable,
  text: string,
  values: unknown[] = [],
): Promise<T[]> => (await client.query<T>(text, values)).rows;

const postPayment = (stack: RequeryStack, idempotencyKey: string) =>
  request(stack.app.getHttpServer())
    .post('/v1/payments')
    .set('Authorization', `Bearer ${stack.token}`)
    .set('Idempotency-Key', idempotencyKey)
    .send({
      billerCode: 'ELECTROCO',
      serviceCode: 'postpaid',
      customerInputs: { meterNumber: METER_NUMBER },
      inquiryId: randomUUID(),
    } as object);

const postBehavior = async (
  stack: RequeryStack,
  behavior: Record<string, unknown>,
) => {
  const response = await fetch(
    `http://127.0.0.1:${stack.mock.ports.control}/__control/behaviors`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(behavior),
    },
  );
  expect(response.status).toBe(201);
};

const customerBalances = async (stack: RequeryStack) => {
  const [balance] = await rows<{
    available: string;
    held: string;
    total: string;
  }>(
    stack.observer,
    `SELECT
       coalesce(sum(amount) FILTER (WHERE bucket = 'AVAILABLE'), 0)::numeric(19,2) AS available,
       coalesce(sum(amount) FILTER (WHERE bucket = 'HELD'), 0)::numeric(19,2) AS held,
       coalesce(sum(amount), 0)::numeric(19,2) AS total
     FROM wallet.ledger_entries WHERE wallet_id = $1`,
    [stack.walletId],
  );
  if (!balance) throw new Error('Customer balance query returned no row.');
  return balance;
};

const statusRequests = (stack: RequeryStack, reference: string): number => {
  const row = stack.mock.db
    .prepare(
      `SELECT count(*) AS count FROM request_log
       WHERE method = 'GET' AND path = ?`,
    )
    .get(`/v1/payments/${reference}`) as { count: number };
  return row.count;
};

describe('Payment requery via RabbitMQ TTL wait queues (e2e)', () => {
  let stack!: RequeryStack;

  beforeEach(async () => {
    stack = await startStack();
  });

  afterEach(async () => {
    await stack?.stop();
  });

  it('routes a timed-out payment through the TTL wait queue and completes it on a confirmed outcome', async () => {
    await postBehavior(stack, {
      biller: 'ELECTROCO',
      operation: 'pay',
      account_ref: METER_NUMBER,
      delay_mode: 'after',
      delay_ms: MOCK_DELAY_MS,
      remaining: 1,
    });

    const response = await postPayment(stack, `requery-ok-${randomUUID()}`);
    expect(response.status).toBe(202);
    expect(response.body).toMatchObject({ status: 'UNKNOWN' });

    const paymentId = response.body.id as string;
    const reference = response.body.reference as string;

    await waitFor(async () => {
      const [payment] = await rows<{ status: string }>(
        stack.observer,
        `SELECT status FROM payments.payment WHERE id = $1`,
        [paymentId],
      );
      return payment?.status === 'COMPLETED' ? payment : undefined;
    });

    const history = await rows<{
      from_status: string;
      to_status: string;
      trigger_event: string;
      metadata: Record<string, unknown>;
    }>(
      stack.observer,
      `SELECT from_status, to_status, trigger_event, metadata
       FROM payments.payment_history
       WHERE payment_id = $1 ORDER BY payment_version`,
      [paymentId],
    );
    expect(history).toEqual([
      expect.objectContaining({
        from_status: 'INITIATED',
        to_status: 'FUNDS_HELD',
      }),
      expect.objectContaining({
        from_status: 'FUNDS_HELD',
        to_status: 'SENT_TO_BILLER',
      }),
      expect.objectContaining({
        from_status: 'SENT_TO_BILLER',
        to_status: 'UNKNOWN',
      }),
      expect.objectContaining({
        from_status: 'UNKNOWN',
        to_status: 'COMPLETED',
        trigger_event: 'BILLER_LATER_CONFIRMED',
        metadata: expect.objectContaining({ source: 'REQUERY' }),
      }),
    ]);

    const [hold] = await rows<{ status: string; amount: string }>(
      stack.observer,
      `SELECT status, amount FROM wallet.holds WHERE payment_id = $1`,
      [paymentId],
    );
    expect(hold).toEqual({ status: 'CAPTURED', amount: '352.50' });

    const outbox = await rows<{ type: string }>(
      stack.observer,
      `SELECT type FROM messaging.outbox_messages
       WHERE payload->>'paymentId' = $1`,
      [paymentId],
    );
    expect(outbox).toEqual([
      { type: 'payment.unknown' },
      { type: 'payment.completed' },
    ]);

    // Once the first re-query resolved the payment, later attempts are skipped.
    expect(statusRequests(stack, reference)).toBe(1);

    for (const delayMs of REQUERY_DELAYS_SECONDS.map(
      (seconds) => seconds * 1000,
    )) {
      await expect(
        stack.verifierChannel.checkQueue(
          delayQueueName(QUEUES.requery, delayMs),
        ),
      ).resolves.toBeDefined();
    }
  });

  it('keeps UNKNOWN and the hold after three unresolved attempts with no refund', async () => {
    await postBehavior(stack, {
      biller: 'ELECTROCO',
      operation: 'pay',
      account_ref: METER_NUMBER,
      delay_mode: 'after',
      delay_ms: MOCK_DELAY_MS,
      remaining: 1,
    });
    await postBehavior(stack, {
      biller: 'ELECTROCO',
      operation: 'status',
      http_status: 503,
      delay_mode: 'before',
      remaining: 3,
    });

    const response = await postPayment(stack, `requery-open-${randomUUID()}`);
    expect(response.status).toBe(202);
    expect(response.body).toMatchObject({ status: 'UNKNOWN' });

    const paymentId = response.body.id as string;
    const reference = response.body.reference as string;

    await waitFor(() => {
      return statusRequests(stack, reference) === 3 ? true : undefined;
    });

    // If a fourth attempt existed, the exhausted status behaviour would let it
    // through and the mock would report PAID.
    await new Promise((resolveWait) => setTimeout(resolveWait, 1_200));

    expect(statusRequests(stack, reference)).toBe(3);

    const [payment] = await rows<{ status: string; version: string }>(
      stack.observer,
      `SELECT status, version FROM payments.payment WHERE id = $1`,
      [paymentId],
    );
    expect(payment).toEqual({ status: 'UNKNOWN', version: '3' });

    const [hold] = await rows<{
      status: string;
      amount: string;
      captured_at: Date | null;
      released_at: Date | null;
    }>(
      stack.observer,
      `SELECT status, amount, captured_at, released_at
       FROM wallet.holds WHERE payment_id = $1`,
      [paymentId],
    );
    expect(hold).toEqual({
      status: 'ACTIVE',
      amount: '352.50',
      captured_at: null,
      released_at: null,
    });

    await expect(customerBalances(stack)).resolves.toEqual({
      available: '647.50',
      held: '352.50',
      total: '1000.00',
    });

    expect(
      await rows(
        stack.observer,
        `SELECT id FROM wallet.ledger_transactions
         WHERE reference IN ($1, $2)`,
        [`capture:${paymentId}`, `release:${paymentId}`],
      ),
    ).toHaveLength(0);

    expect(
      await rows(
        stack.observer,
        `SELECT type FROM messaging.outbox_messages
         WHERE payload->>'paymentId' = $1`,
        [paymentId],
      ),
    ).toEqual([{ type: 'payment.unknown' }]);
  });
});
