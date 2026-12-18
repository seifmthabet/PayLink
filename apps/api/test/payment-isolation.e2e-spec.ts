import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import { asc, eq } from 'drizzle-orm';
import { Pool, type PoolClient } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { Role } from '../src/common/auth/roles.enum.js';
import { DATABASE_CONNECTION, type Database } from '../src/database/index.js';
import {
  notificationAttempts,
  notifications as notificationsTable,
  SMS_STUB_ALWAYS_FAIL_CODE,
  StubSmsChannelAdapter,
} from '@repo/notifications';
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
import {
  startRabbitMqTestBroker,
  type StartedRabbitMqTestBroker,
} from './helpers/rabbitmq-testcontainer.js';

const METER_NUMBER = '10000001';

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

async function waitFor<T>(
  probe: () => Promise<T | undefined>,
  description: string,
  timeoutMs = 30_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await probe();
    if (result !== undefined) {
      return result;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  throw new Error(`Timed out waiting for ${description}`);
}

describe('Notification worker payment isolation (e2e)', () => {
  let apiApp: INestApplication<App>;
  let workerApp: INestApplication<App> | undefined;
  let testDb: StartedPostgresTestDatabase;
  let testBroker: StartedRabbitMqTestBroker;
  let observer: Pool;
  let mock: MockBillersInstance;
  let db: Database;
  let walletLedger: WalletLedgerService;
  let tokenService: TokenService;

  const previousEnv: Record<string, string | undefined> = {};
  const setEnv = (key: string, value: string): void => {
    if (!(key in previousEnv)) {
      previousEnv[key] = process.env[key];
    }
    process.env[key] = value;
  };

  let accountId: string;
  let walletId: string;
  let billerId: string;
  let serviceId: string;
  let token: string;

  const queryRows = async <T extends Record<string, unknown>>(
    client: Pick<PoolClient, 'query'> | Pool | Database,
    text: string,
    values: unknown[] = [],
  ): Promise<T[]> => {
    const result = await (client as Pool).query<T>(text, values);
    return result.rows;
  };

  const balances = async (
    client: Pick<PoolClient, 'query'> | Pool,
  ): Promise<{ available: string; held: string; total: string }> => {
    const [row] = await queryRows<{
      available: string;
      held: string;
      total: string;
    }>(
      client,
      `SELECT
         coalesce(sum(amount) FILTER (WHERE bucket = 'AVAILABLE'), 0)::numeric(19,2) AS available,
         coalesce(sum(amount) FILTER (WHERE bucket = 'HELD'), 0)::numeric(19,2) AS held,
         coalesce(sum(amount), 0)::numeric(19,2) AS total
       FROM wallet.ledger_entries
       WHERE wallet_id = $1`,
      [walletId],
    );
    if (!row) {
      throw new Error('Missing balance row');
    }
    return row;
  };

  const loadNotifications = async (paymentId: string) => {
    const rows = await db
      .select()
      .from(notificationsTable)
      .where(eq(notificationsTable.paymentId, paymentId))
      .orderBy(asc(notificationsTable.channel));
    return Promise.all(
      rows.map(async (row) => ({
        ...row,
        attemptsList: await db
          .select()
          .from(notificationAttempts)
          .where(eq(notificationAttempts.notificationId, row.id))
          .orderBy(asc(notificationAttempts.attemptNumber)),
      })),
    );
  };

  beforeAll(async () => {
    mock = await createMockElectroCo();
    [testDb, testBroker] = await Promise.all([
      startPostgresTestDatabase({
        migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
      }),
      startRabbitMqTestBroker(),
    ]);

    setEnv('DATABASE_URL', testDb.connectionUri);
    setEnv('RABBITMQ_URL', testBroker.amqpUrl);
    setEnv('RABBITMQ_CONSUMER_RETRY_DELAY_MS', '100');
    setEnv('RABBITMQ_CONSUMER_MAX_RETRY_DELAY_MS', '200');
    setEnv('MESSAGING_OUTBOX_POLL_MS', '100');
    setEnv('ELECTROCO_BASE_URL', `http://127.0.0.1:${mock.ports.electroco}`);
    setEnv('ELECTROCO_API_VERSION', 'v1');
    setEnv('ELECTROCO_TIMEOUT_MS', '10000');
    setEnv('AQUACO_BASE_URL', `http://127.0.0.1:${mock.ports.aquaco}`);
    setEnv('TOPUPNET_BASE_URL', `http://127.0.0.1:${mock.ports.topupnet}`);
    setEnv('NOTIFICATIONS_PREFETCH', '2');
    setEnv('NOTIFICATIONS_RETRY_DELAYS_MS', '100,200,300');
    setEnv('NOTIFICATIONS_SMS_ALWAYS_FAIL', 'true');
    setEnv('NOTIFICATIONS_SMS_FAILURE_MODE', 'retryable');

    accountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email)
       VALUES ($1, 'customer', 'Isolation Customer', $2)`,
      [accountId, `${accountId}@example.test`],
    );

    const biller = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.billers (code, name, protocol, is_active)
       VALUES ('ELECTROCO', 'ElectroCo', 'REST_JSON', true)
       RETURNING id`,
    );
    billerId = biller.rows[0]!.id;

    const service = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.biller_services
         (biller_id, code, name, category, min_amount, max_amount, is_active)
       VALUES ($1, 'postpaid', 'Postpaid electricity', 'ELECTRICITY', 5.00, 500.00, true)
       RETURNING id`,
      [billerId],
    );
    serviceId = service.rows[0]!.id;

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

    const apiModule: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    apiApp = apiModule.createNestApplication<INestApplication<App>>();
    apiApp.enableShutdownHooks();
    await apiApp.init();
    await apiApp.listen(0, '127.0.0.1');

    db = apiApp.get<Database>(DATABASE_CONNECTION);
    tokenService = apiApp.get(TokenService);
    walletLedger = apiApp.get(WalletLedgerService);
    token = (
      await tokenService.issue(accountId, { claims: { role: Role.Customer } })
    ).accessToken;

    const wallet = await walletLedger.createWalletForAccount(accountId);
    walletId = wallet.id;
    await walletLedger.topUpWithCard({
      accountId,
      amount: '1000.00',
      actorId: accountId,
      idempotencyKey: `seed-${accountId}`,
    });

    observer = new Pool({
      connectionString: testDb.connectionUri,
      max: 2,
    });

    const { AppModule: WorkerAppModule } = await import(
      '../../notifications-worker/src/app.module.js'
    );
    const workerModule: TestingModule = await Test.createTestingModule({
      imports: [WorkerAppModule],
    }).compile();
    workerApp =
      workerModule.createNestApplication<INestApplication<App>>();
    workerApp.enableShutdownHooks();
    await workerApp.init();

    await waitFor(async () => {
      const info = await testDb.pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM pg_stat_activity
         WHERE query LIKE '%notification.payment%'`,
      );
      return Number(info.rows[0]?.count ?? 0) >= 1 ? true : undefined;
    }, 'worker startup');
  });

  afterAll(async () => {
    try {
      await workerApp?.close();
      await apiApp?.close();
    } finally {
      observer?.end().catch(() => undefined);
      try {
        await mock?.close();
      } finally {
        await Promise.all([testDb?.stop(), testBroker?.stop()]);
        for (const [key, value] of Object.entries(previousEnv)) {
          if (value === undefined) {
            delete process.env[key];
          } else {
            process.env[key] = value;
          }
        }
      }
    }
  });

  it('exhausts SMS retries at undelivered without changing the COMPLETED payment, wallet, audit, or biller state', async () => {
    const requestBody = {
      billerCode: 'ELECTROCO',
      serviceCode: 'postpaid',
      customerInputs: { meterNumber: METER_NUMBER },
      inquiryId: randomUUID(),
    };

    const response = await request(apiApp.getHttpServer())
      .post('/v1/payments')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', `isolation-${randomUUID()}`)
      .send(requestBody);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('COMPLETED');
    const paymentId = response.body.id as string;
    expect(paymentId).toBeTruthy();

    const paymentSnapshot = async () =>
      queryRows<Record<string, unknown>>(
        observer,
        `SELECT * FROM payments.payment WHERE id = $1`,
        [paymentId],
      );
    const historySnapshot = async () =>
      queryRows<Record<string, unknown>>(
        observer,
        `SELECT * FROM payments.payment_history WHERE payment_id = $1 ORDER BY payment_version`,
        [paymentId],
      );
    const holdSnapshot = async () =>
      queryRows<Record<string, unknown>>(
        observer,
        `SELECT * FROM wallet.holds WHERE payment_id = $1 ORDER BY id`,
        [paymentId],
      );
    const ledgerSnapshot = async () =>
      queryRows<Record<string, unknown>>(
        observer,
        `SELECT * FROM wallet.ledger_entries ORDER BY id`,
      );
    const auditSnapshot = async () =>
      queryRows<Record<string, unknown>>(
        observer,
        `SELECT * FROM audit.audit_log WHERE correlation_id = $1 ORDER BY id`,
        [paymentId],
      );
    const outboxSnapshot = async () =>
      queryRows<Record<string, unknown>>(
        observer,
        `SELECT id, message_id, type, payload, published_at
         FROM messaging.outbox_messages
         WHERE payload->>'paymentId' = $1
         ORDER BY id`,
        [paymentId],
      );
    const mockPaymentSnapshot = async () =>
      mock.db
        .prepare(
          `SELECT reference, status, account_ref, amount_piasters, biller_reference
           FROM payments WHERE biller = 'ELECTROCO' ORDER BY reference`,
        )
        .all() as Array<Record<string, unknown>>;
    const mockRequestSnapshot = async () =>
      mock.db
        .prepare(
          `SELECT id, method, path, status
           FROM request_log WHERE biller = 'ELECTROCO' ORDER BY id`,
        )
        .all() as Array<Record<string, unknown>>;

    const before = {
      payment: await paymentSnapshot(),
      history: await historySnapshot(),
      hold: await holdSnapshot(),
      ledger: await ledgerSnapshot(),
      balances: await balances(observer),
      audit: await auditSnapshot(),
      outbox: await outboxSnapshot(),
      mockPayments: await mockPaymentSnapshot(),
      mockRequests: await mockRequestSnapshot(),
    };

    expect(before.payment[0]).toMatchObject({
      status: 'COMPLETED',
      version: '3',
    });
    expect(before.outbox).toHaveLength(1);
    expect(before.outbox[0]).toMatchObject({
      message_id: `payment-completed:${paymentId}`,
      type: 'payment.completed',
    });
    expect(
      before.mockRequests.filter((entry) => entry.path === '/v1/payments'),
    ).toHaveLength(1);

    const notified = await waitFor(async () => {
      const rows = await loadNotifications(paymentId);
      if (
        rows.length === 2 &&
        rows.some(
          (row) =>
            row.channel === 'sms' &&
            row.status === 'undelivered' &&
            row.attempts === 4 &&
            row.attemptsList.length === 4 &&
            row.attemptsList.every((attempt) => attempt.status === 'failed'),
        ) &&
        rows.some(
          (row) =>
            row.channel === 'push' &&
            row.status === 'sent' &&
            row.attempts === 1,
        )
      ) {
        return rows;
      }
      return undefined;
    }, 'notification retry exhaustion');

    const sms = notified.find((row) => row.channel === 'sms')!;
    expect(sms.attemptsList.map((attempt) => attempt.errorCode)).toEqual([
      SMS_STUB_ALWAYS_FAIL_CODE,
      SMS_STUB_ALWAYS_FAIL_CODE,
      SMS_STUB_ALWAYS_FAIL_CODE,
      SMS_STUB_ALWAYS_FAIL_CODE,
    ]);
    expect(
      workerApp!
        .get(StubSmsChannelAdapter)
        .getRecordedAttempts()
        .filter(
          (entry) =>
            entry.request.metadata?.notificationId === sms.id,
        ),
    ).toHaveLength(4);

    // Allow any accidental late side effects to surface before snapshots.
    await new Promise((resolveWait) => setTimeout(resolveWait, 500));

    const after = {
      payment: await paymentSnapshot(),
      history: await historySnapshot(),
      hold: await holdSnapshot(),
      ledger: await ledgerSnapshot(),
      balances: await balances(observer),
      audit: await auditSnapshot(),
      outbox: await outboxSnapshot(),
      mockPayments: await mockPaymentSnapshot(),
      mockRequests: await mockRequestSnapshot(),
    };

    expect(after.payment).toEqual(before.payment);
    expect(after.history).toEqual(before.history);
    expect(after.hold).toEqual(before.hold);
    expect(after.ledger).toEqual(before.ledger);
    expect(after.balances).toEqual(before.balances);
    expect(after.audit).toEqual(before.audit);
    expect(after.mockPayments).toEqual(before.mockPayments);
    expect(after.mockRequests).toEqual(before.mockRequests);
    expect(after.outbox).toHaveLength(before.outbox.length);
    expect(after.outbox[0]).toMatchObject({
      id: before.outbox[0]?.id,
      message_id: before.outbox[0]?.message_id,
      type: before.outbox[0]?.type,
      payload: before.outbox[0]?.payload,
    });
    expect(after.outbox[0]?.published_at).toBeInstanceOf(Date);

    // A stale retry message after terminal state must not change payment state.
    const lateLedger = await ledgerSnapshot();
    expect(lateLedger).toHaveLength(before.ledger.length);
  });
});
