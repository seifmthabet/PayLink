import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import { Pool, type PoolClient } from 'pg';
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

const MOCK_DELAY_MS = 12_000;
const ADAPTER_TIMEOUT_MS = 10_000;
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

interface Queryable {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[] }>;
}

describe('ElectroCo payment timeout to UNKNOWN (e2e)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let observer: Pool;
  let mock: MockBillersInstance;
  let tokenService: TokenService;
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

  const controlUrl = (path: string): string =>
    `http://127.0.0.1:${mock.ports.control}${path}`;

  const postPayment = (body: unknown, idempotencyKey: string) =>
    request(app.getHttpServer())
      .post('/v1/payments')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', idempotencyKey)
      .send(body as object);

  const customerBalances = async (client: Queryable) => {
    const [balance] = await rows<{
      available: string;
      held: string;
      total: string;
    }>(
      client,
      `SELECT
         coalesce(sum(amount) FILTER (WHERE bucket = 'AVAILABLE'), 0)::numeric(19,2) AS available,
         coalesce(sum(amount) FILTER (WHERE bucket = 'HELD'), 0)::numeric(19,2) AS held,
         coalesce(sum(amount), 0)::numeric(19,2) AS total
       FROM wallet.ledger_entries WHERE wallet_id = $1`,
      [walletId],
    );
    if (!balance) throw new Error('Customer balance query returned no row.');
    return balance;
  };

  const ledgerEntriesForReference = (client: Queryable, reference: string) =>
    rows<{
      amount: string;
      bucket: string;
      entry_type: string;
      wallet_id: string;
    }>(
      client,
      `SELECT le.amount, le.bucket, le.entry_type, le.wallet_id
       FROM wallet.ledger_entries le
       JOIN wallet.ledger_transactions lt ON lt.id = le.ledger_transaction_id
       WHERE lt.reference = $1
       ORDER BY le.entry_type, le.bucket`,
      [reference],
    );

  const waitForMockPayment = async (timeoutMs = 5_000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const row = mock.db
        .prepare(
          `SELECT reference, status FROM payments
           WHERE biller = 'ELECTROCO' AND account_ref = ?`,
        )
        .get(METER_NUMBER) as
        | { reference: string; status: string }
        | undefined;
      if (row) return row;
      await new Promise((resolveWait) => setTimeout(resolveWait, 20));
    }
    throw new Error('The ElectroCo mock never inserted the payment.');
  };

  const assertLocksAvailable = async (
    paymentId: string,
    holdId: string,
  ): Promise<void> => {
    const client: PoolClient = await observer.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT id FROM payments.payment WHERE id = $1 FOR UPDATE NOWAIT`,
        [paymentId],
      );
      await client.query(
        `SELECT id FROM wallet.wallets WHERE id = $1 FOR UPDATE NOWAIT`,
        [walletId],
      );
      await client.query(
        `SELECT id FROM wallet.holds WHERE id = $1 FOR UPDATE NOWAIT`,
        [holdId],
      );
      await client.query('ROLLBACK');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  };

  beforeAll(async () => {
    mock = await createMockElectroCo();
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });

    setEnv('DATABASE_URL', testDb.connectionUri);
    setEnv('ELECTROCO_BASE_URL', `http://127.0.0.1:${mock.ports.electroco}`);
    setEnv('ELECTROCO_API_VERSION', 'v1');
    setEnv('ELECTROCO_TIMEOUT_MS', String(ADAPTER_TIMEOUT_MS));
    setEnv('AQUACO_BASE_URL', `http://127.0.0.1:${mock.ports.aquaco}`);
    setEnv('TOPUPNET_BASE_URL', `http://127.0.0.1:${mock.ports.topupnet}`);
    setEnv('RABBITMQ_URL', '');

    accountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email)
       VALUES ($1, 'customer', 'Timeout Customer', $2)`,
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

    tokenService = app.get(TokenService);
    walletLedger = app.get(WalletLedgerService);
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

    observer = new Pool({ connectionString: testDb.connectionUri, max: 2 });

    const behaviorResponse = await fetch(controlUrl('/__control/behaviors'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        biller: 'ELECTROCO',
        operation: 'pay',
        account_ref: METER_NUMBER,
        delay_mode: 'after',
        delay_ms: MOCK_DELAY_MS,
        remaining: 1,
      }),
    });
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

  it(
    'persists UNKNOWN at the real 10 s timeout, keeps the hold, replays 202 and ignores the late 12 s success',
    async () => {
      const requestBody = {
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        customerInputs: { meterNumber: METER_NUMBER },
        inquiryId: randomUUID(),
      };
      const idempotencyKey = `timeout-${randomUUID()}`;
      const startedAt = Date.now();

      let settled = false;
      const firstRequest = postPayment(requestBody, idempotencyKey).then(
        (response) => {
          settled = true;
          return response;
        },
      );
      const mockPayment = await waitForMockPayment();
      const timerStarted = Date.now() - startedAt;

      const inFlight = await rows<{
        id: string;
        status: string;
        version: string;
        biller_reference: string | null;
      }>(
        observer,
        `SELECT id, status, version, biller_reference
         FROM payments.payment WHERE reference = $1`,
        [mockPayment.reference],
      );
      expect(inFlight).toEqual([
        {
          id: expect.any(String),
          status: 'SENT_TO_BILLER',
          version: '2',
          biller_reference: null,
        },
      ]);
      const paymentId = inFlight[0]!.id;

      await expect(customerBalances(observer)).resolves.toEqual({
        available: '647.50',
        held: '352.50',
        total: '1000.00',
      });
      const [hold] = await rows<{ id: string; status: string }>(
        observer,
        `SELECT id, status FROM wallet.holds WHERE payment_id = $1`,
        [paymentId],
      );
      expect(hold).toMatchObject({ status: 'ACTIVE' });
      await assertLocksAvailable(paymentId, hold!.id);
      expect(settled).toBe(false);

      // A duplicate while the biller call is in flight gets the provisional
      // processing response and never starts a second payment.
      const inFlightDuplicate = await postPayment(requestBody, idempotencyKey);
      expect(inFlightDuplicate.status).toBe(202);
      expect(inFlightDuplicate.body).toMatchObject({
        id: paymentId,
        reference: mockPayment.reference,
        status: 'UNKNOWN',
        billerReference: null,
      });

      const response = await firstRequest;
      const elapsed = Date.now() - startedAt;

      expect(response.status).toBe(202);
      expect(response.body).toEqual({
        id: paymentId,
        reference: mockPayment.reference,
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        amount: '350.00',
        fee: '2.50',
        total: '352.50',
        currency: 'EGP',
        status: 'UNKNOWN',
        billerReference: null,
      });
      expect(elapsed).toBeGreaterThanOrEqual(ADAPTER_TIMEOUT_MS - 100);
      expect(elapsed).toBeLessThan(MOCK_DELAY_MS);
      expect(timerStarted).toBeLessThan(MOCK_DELAY_MS);

      const timedOut = await rows<{
        status: string;
        version: string;
        biller_reference: string | null;
      }>(
        observer,
        `SELECT status, version, biller_reference
         FROM payments.payment WHERE id = $1`,
        [paymentId],
      );
      expect(timedOut).toEqual([
        { status: 'UNKNOWN', version: '3', biller_reference: null },
      ]);

      const history = await rows<{
        payment_version: string;
        from_status: string;
        to_status: string;
        trigger_event: string;
        actor_id: string | null;
        metadata: Record<string, unknown>;
      }>(
        observer,
        `SELECT payment_version, from_status, to_status, trigger_event,
                actor_id, metadata
         FROM payments.payment_history
         WHERE payment_id = $1 ORDER BY payment_version`,
        [paymentId],
      );
      expect(history).toEqual([
        {
          payment_version: '1',
          from_status: 'INITIATED',
          to_status: 'FUNDS_HELD',
          trigger_event: 'FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE',
          actor_id: null,
          metadata: {},
        },
        {
          payment_version: '2',
          from_status: 'FUNDS_HELD',
          to_status: 'SENT_TO_BILLER',
          trigger_event: 'REQUEST_SENT_TO_BILLER',
          actor_id: null,
          metadata: {},
        },
        {
          payment_version: '3',
          from_status: 'SENT_TO_BILLER',
          to_status: 'UNKNOWN',
          trigger_event: 'BILLER_TIMEOUT',
          actor_id: 'system:biller-outcome',
          metadata: { source: 'SYNC' },
        },
      ]);

      await expect(customerBalances(observer)).resolves.toEqual({
        available: '647.50',
        held: '352.50',
        total: '1000.00',
      });
      const holdAfter = await rows<{
        id: string;
        status: string;
        amount: string;
        captured_at: Date | null;
        released_at: Date | null;
      }>(
        observer,
        `SELECT id, status, amount, captured_at, released_at
         FROM wallet.holds WHERE payment_id = $1`,
        [paymentId],
      );
      expect(holdAfter).toEqual([
        {
          id: hold!.id,
          status: 'ACTIVE',
          amount: '352.50',
          captured_at: null,
          released_at: null,
        },
      ]);
      await assertLocksAvailable(paymentId, hold!.id);

      const holdEntries = await ledgerEntriesForReference(
        observer,
        `hold:${paymentId}`,
      );
      expect(holdEntries).toEqual([
        {
          wallet_id: walletId,
          amount: '-352.50',
          bucket: 'AVAILABLE',
          entry_type: 'HOLD',
        },
        {
          wallet_id: walletId,
          amount: '352.50',
          bucket: 'HELD',
          entry_type: 'HOLD',
        },
      ]);
      expect(
        await rows(
          observer,
          `SELECT id FROM wallet.ledger_transactions
           WHERE reference IN ($1, $2)`,
          [`capture:${paymentId}`, `release:${paymentId}`],
        ),
      ).toHaveLength(0);

      const audit = await rows<{
        action: string;
        entity_id: string;
        actor_id: string | null;
        actor_type: string;
        reason: string | null;
        details: Record<string, unknown>;
      }>(
        observer,
        `SELECT action, entity_id, actor_id, actor_type, reason, details
         FROM audit.audit_log
         WHERE correlation_id = $1 ORDER BY action`,
        [paymentId],
      );
      expect(audit).toEqual([
        {
          action: 'fraud.account_limit.checked',
          entity_id: accountId,
          actor_id: null,
          actor_type: 'SYSTEM',
          reason: 'Daily account limit check passed',
          details: {
            accountId,
            paymentId,
            accountType: 'basic',
            configuredLimit: '5000.00',
            usedBeforeRequest: '0.00',
            requestedAmount: '352.50',
            remainingBeforeRequest: '5000.00',
            currency: 'EGP',
          },
        },
        {
          action: 'payment.outcome.applied',
          entity_id: paymentId,
          actor_id: null,
          actor_type: 'SYSTEM',
          reason: null,
          details: {
            outcomeStatus: 'UNKNOWN',
            source: 'SYNC',
            previousStatus: 'SENT_TO_BILLER',
            currentStatus: 'UNKNOWN',
            version: 3,
            appliedTransitions: 1,
            billerReference: null,
          },
        },
        {
          action: 'wallet.hold.succeeded',
          entity_id: hold!.id,
          actor_id: accountId,
          actor_type: 'USER',
          reason: null,
          details: {
            amount: '352.50',
            paymentId,
            walletId,
          },
        },
      ]);

      expect(
        await rows(
          observer,
          `SELECT type FROM messaging.outbox_messages
           WHERE payload->>'paymentId' = $1`,
          [paymentId],
        ),
      ).toEqual([{ type: 'payment.unknown' }]);

      const counts = async () =>
        rows<{ name: string; count: string }>(
          observer,
          `SELECT 'payments' AS name, count(*)::text AS count FROM payments.payment WHERE customer_id = $1
           UNION ALL SELECT 'holds', count(*)::text FROM wallet.holds WHERE payment_id = $2
           UNION ALL SELECT 'ledger_transactions', count(*)::text FROM wallet.ledger_transactions
           UNION ALL SELECT 'audit', count(*)::text FROM audit.audit_log WHERE correlation_id = $2::text
           UNION ALL SELECT 'outbox', count(*)::text FROM messaging.outbox_messages WHERE payload->>'paymentId' = $2::text`,
          [accountId, paymentId],
        );
      const beforeReplay = await counts();

      const replay = await postPayment(requestBody, idempotencyKey);
      expect(replay.status).toBe(202);
      expect(replay.body).toEqual(response.body);
      expect(await counts()).toEqual(beforeReplay);

      // Let the mock finish its actual 12 s after-effect. It received the
      // request before hanging up, but no callback exists to apply that result.
      await new Promise((resolveWait) =>
        setTimeout(resolveWait, Math.max(0, MOCK_DELAY_MS - elapsed + 300)),
      );
      const mockFinished = mock.db
        .prepare(
          `SELECT status FROM payments
           WHERE biller = 'ELECTROCO' AND reference = ?`,
        )
        .get(mockPayment.reference) as { status: string };
      expect(mockFinished.status).toBe('PAID');

      expect(
        await rows(
          observer,
          `SELECT status, version FROM payments.payment WHERE id = $1`,
          [paymentId],
        ),
      ).toEqual([{ status: 'UNKNOWN', version: '3' }]);
      await expect(customerBalances(observer)).resolves.toEqual({
        available: '647.50',
        held: '352.50',
        total: '1000.00',
      });
      expect(
        await rows(
          observer,
          `SELECT type FROM messaging.outbox_messages
           WHERE payload->>'paymentId' = $1`,
          [paymentId],
        ),
      ).toEqual([{ type: 'payment.unknown' }]);

      const detail = await request(app.getHttpServer())
        .get(`/v1/payments/${mockPayment.reference}`)
        .set('Authorization', `Bearer ${token}`);
      expect(detail.status).toBe(200);
      expect(detail.body).toMatchObject({
        id: paymentId,
        reference: mockPayment.reference,
        status: 'UNKNOWN',
        billerReference: null,
      });
      expect(detail.body.history.at(-1)).toMatchObject({
        fromStatus: 'SENT_TO_BILLER',
        toStatus: 'UNKNOWN',
        event: 'BILLER_TIMEOUT',
      });

      expect(
        mock.db
          .prepare(
            `SELECT count(*) AS count FROM payments WHERE biller = 'ELECTROCO'`,
          )
          .get(),
      ).toEqual({ count: 1 });
    },
    25_000,
  );
});
