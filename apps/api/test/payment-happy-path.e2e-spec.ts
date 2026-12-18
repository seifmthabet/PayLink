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
import { createMockBillers, type MockBillersInstance } from '../../mock-billers/src/app.js';
import { loadConfig } from '../../mock-billers/src/config.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

const MOCK_DELAY_MS = 5_000;
const METER_NUMBER = '10000001';
const SECOND_METER_NUMBER = '10000098';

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

describe('ElectroCo payment happy path (e2e)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let observer: Pool;
  let mock: MockBillersInstance;
  let tokenService: TokenService;
  let walletLedger: WalletLedgerService;

  let accountId: string;
  let walletId: string;
  let billerId: string;
  let serviceId: string;
  let token: string;

  const previousEnv: Record<string, string | undefined> = {};

  const setEnv = (key: string, value: string): void => {
    if (!(key in previousEnv)) {
      previousEnv[key] = process.env[key];
    }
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

  const customerBalances = async (
    client: Queryable,
  ): Promise<{ available: string; held: string; total: string }> => {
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
       FROM wallet.ledger_entries
       WHERE wallet_id = $1`,
      [walletId],
    );
    // The query always returns exactly one row.
    if (!balance) throw new Error('Customer balance query returned no row.');
    return balance;
  };

  const ledgerEntriesForReference = (client: Queryable, reference: string) =>
    rows<{
      amount: string;
      bucket: string;
      entry_type: string;
      system_key: string | null;
      wallet_id: string;
    }>(
      client,
      `SELECT le.amount, le.bucket, le.entry_type, w.system_key, le.wallet_id
       FROM wallet.ledger_entries le
       JOIN wallet.ledger_transactions lt ON lt.id = le.ledger_transaction_id
       JOIN wallet.wallets w ON w.id = le.wallet_id
       WHERE lt.reference = $1
       ORDER BY le.amount::numeric, le.entry_type`,
      [reference],
    );

  const ledgerNet = async (
    client: Queryable,
    reference: string,
  ): Promise<string> => {
    const [row] = await rows<{ net: string }>(
      client,
      `SELECT coalesce(sum(le.amount), 0)::numeric(19,2) AS net
       FROM wallet.ledger_entries le
       JOIN wallet.ledger_transactions lt ON lt.id = le.ledger_transaction_id
       WHERE lt.reference = $1`,
      [reference],
    );
    return row?.net ?? '';
  };

  const waitForMockPayment = async (
    timeoutMs = 5_000,
  ): Promise<{ reference: string; biller_reference: string | null }> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const row = mock.db
        .prepare(
          `SELECT reference, biller_reference
           FROM payments
           WHERE biller = 'ELECTROCO' AND account_ref = ?`,
        )
        .get(METER_NUMBER) as
        | { reference: string; biller_reference: string | null }
        | undefined;
      if (row) return row;
      await new Promise((resolveWait) => setTimeout(resolveWait, 20));
    }
    throw new Error('The ElectroCo mock never accepted the payment.');
  };

  const assertLocksReleased = async (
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
    setEnv('ELECTROCO_TIMEOUT_MS', '10000');
    setEnv('AQUACO_BASE_URL', `http://127.0.0.1:${mock.ports.aquaco}`);
    setEnv('TOPUPNET_BASE_URL', `http://127.0.0.1:${mock.ports.topupnet}`);
    setEnv('TOPUPNET_CALLBACK_URL', 'http://127.0.0.1:1/v1/callbacks/topupnet');
    setEnv('RABBITMQ_URL', '');

    accountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email)
       VALUES ($1, 'customer', 'Happy Path Customer', $2)`,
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
       VALUES ($1, 'postpaid', 'Postpaid electricity', 'ELECTRICITY', 5.00, 5000.00, true)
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

    const openService = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.biller_services
         (biller_id, code, name, category, amount_mode, min_amount, max_amount, is_active)
       VALUES ($1, 'custom_electricity', 'Custom electricity amount', 'ELECTRICITY', 'open', 5.00, 5000.00, true)
       RETURNING id`,
      [billerId],
    );
    await testDb.pool.query(
      `INSERT INTO catalog.input_fields
         (service_id, name, label, validation_regex, is_required, is_active)
       VALUES ($1, 'meterNumber', 'Meter number', '^\\d{8}$', true, true)`,
      [openService.rows[0]!.id],
    );

    const topupBiller = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.billers (code, name, protocol, is_active)
       VALUES ('TOPUPNET', 'TopUpNet', 'REST_JSON', true)
       RETURNING id`,
    );
    const topupService = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.biller_services
         (biller_id, code, name, category, amount_mode, min_amount, max_amount, is_active)
       VALUES ($1, 'airtime', 'Mobile top-up', 'MOBILE', 'open', 5.00, 1000.00, true)
       RETURNING id`,
      [topupBiller.rows[0]!.id],
    );
    await testDb.pool.query(
      `INSERT INTO catalog.input_fields
         (service_id, name, label, validation_regex, is_required, is_active)
       VALUES ($1, 'msisdn', 'Mobile number', '^01[0125]\\d{8}$', true, true)`,
      [topupService.rows[0]!.id],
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

    observer = new Pool({
      connectionString: testDb.connectionUri,
      max: 1,
    });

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
          if (value === undefined) {
            delete process.env[key];
          } else {
            process.env[key] = value;
          }
        }
      }
    }
  });

  it('completes an ElectroCo payment with committed hold, capture, audit, outbox and idempotent replay', async () => {
    await expect(
      walletLedger.getWalletBalances(accountId),
    ).resolves.toMatchObject({
      available: '1000.00',
      held: '0.00',
      total: '1000.00',
    });

    const requestBody = {
      billerCode: 'ELECTROCO',
      serviceCode: 'postpaid',
      customerInputs: { meterNumber: METER_NUMBER },
      inquiryId: randomUUID(),
    };
    const idempotencyKey = `pay-${randomUUID()}`;

    let settled = false;
    const paymentResponsePromise = postPayment(requestBody, idempotencyKey).then(
      (response) => {
        settled = true;
        return response;
      },
    );

    const mockPayment = await waitForMockPayment();
    expect(mockPayment.reference).toBeTruthy();

    const paymentRowsDuringCall = await rows<{
      id: string;
      reference: string;
      status: string;
      version: string;
      amount: string;
      fee: string;
      commission: string;
      total: string;
      service_id: string | null;
      biller_id: string;
      bill_account_ref: string | null;
      biller_reference: string | null;
    }>(
      observer,
      `SELECT id, reference, status, version, amount, fee, commission, total,
              service_id, biller_id, bill_account_ref, biller_reference
       FROM payments.payment
       WHERE reference = $1`,
      [mockPayment.reference],
    );
    expect(paymentRowsDuringCall).toHaveLength(1);
    const inFlightPayment = paymentRowsDuringCall[0]!;
    const paymentId = inFlightPayment.id;
    expect(inFlightPayment).toMatchObject({
      reference: mockPayment.reference,
      status: 'SENT_TO_BILLER',
      version: '2',
      amount: '350.00',
      fee: '2.50',
      commission: '0.00',
      total: '352.50',
      service_id: serviceId,
      biller_id: billerId,
      bill_account_ref: null,
      biller_reference: null,
    });

    const historyDuringCall = await rows<{
      payment_version: string;
      from_status: string;
      to_status: string;
      trigger_event: string;
    }>(
      observer,
      `SELECT payment_version, from_status, to_status, trigger_event
       FROM payments.payment_history
       WHERE payment_id = $1
       ORDER BY payment_version`,
      [paymentId],
    );
    expect(historyDuringCall).toEqual([
      {
        payment_version: '1',
        from_status: 'INITIATED',
        to_status: 'FUNDS_HELD',
        trigger_event: 'FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE',
      },
      {
        payment_version: '2',
        from_status: 'FUNDS_HELD',
        to_status: 'SENT_TO_BILLER',
        trigger_event: 'REQUEST_SENT_TO_BILLER',
      },
    ]);

    const holdsDuringCall = await rows<{
      id: string;
      status: string;
      amount: string;
      wallet_id: string;
    }>(
      observer,
      `SELECT id, status, amount, wallet_id
       FROM wallet.holds
       WHERE payment_id = $1`,
      [paymentId],
    );
    expect(holdsDuringCall).toEqual([
      {
        id: expect.any(String),
        status: 'ACTIVE',
        amount: '352.50',
        wallet_id: walletId,
      },
    ]);
    const holdId = holdsDuringCall[0]!.id;

    const holdEntries: Array<Record<string, unknown>> =
      await ledgerEntriesForReference(observer, `hold:${paymentId}`);
    expect(
      holdEntries.map(({ wallet_id: entryWallet, ...rest }) => ({
        walletId: entryWallet,
        ...rest,
      })),
    ).toEqual([
      {
        walletId,
        amount: '-352.50',
        bucket: 'AVAILABLE',
        entry_type: 'HOLD',
        system_key: null,
      },
      {
        walletId,
        amount: '352.50',
        bucket: 'HELD',
        entry_type: 'HOLD',
        system_key: null,
      },
    ]);
    await expect(ledgerNet(observer, `hold:${paymentId}`)).resolves.toBe(
      '0.00',
    );

    const balancesDuringCall = await customerBalances(observer);
    expect(balancesDuringCall).toEqual({
      available: '647.50',
      held: '352.50',
      total: '1000.00',
    });

    const holdAuditDuringCall = await rows<{
      action: string;
      entity_id: string;
      actor_id: string | null;
      actor_type: string;
      correlation_id: string | null;
      details: Record<string, unknown>;
    }>(
      observer,
      `SELECT action, entity_id, actor_id, actor_type, correlation_id, details
       FROM audit.audit_log
       WHERE correlation_id = $1
       ORDER BY action`,
      [paymentId],
    );
    expect(holdAuditDuringCall).toEqual([
      {
        action: 'fraud.account_limit.checked',
        entity_id: accountId,
        actor_id: null,
        actor_type: 'SYSTEM',
        correlation_id: paymentId,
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
        action: 'wallet.hold.succeeded',
        entity_id: holdId,
        actor_id: accountId,
        actor_type: 'USER',
        correlation_id: paymentId,
        details: {
          amount: '352.50',
          paymentId,
          walletId,
        },
      },
    ]);

    const captureDuringCall = await rows(
      observer,
      `SELECT id FROM wallet.ledger_transactions WHERE reference = $1`,
      [`capture:${paymentId}`],
    );
    expect(captureDuringCall).toHaveLength(0);
    expect(
      await rows(
        observer,
        `SELECT id FROM wallet.holds WHERE payment_id = $1 AND status = 'CAPTURED'`,
        [paymentId],
      ),
    ).toHaveLength(0);
    expect(
      await rows(
        observer,
        `SELECT id FROM messaging.outbox_messages WHERE payload->>'paymentId' = $1`,
        [paymentId],
      ),
    ).toHaveLength(0);

    await assertLocksReleased(paymentId, holdId);
    expect(settled).toBe(false);

    const response = await paymentResponsePromise;
    expect(response.status).toBe(200);
    expect(response.headers['idempotency-replayed']).toBeUndefined();

    const finalPaymentRows = await rows<{
      status: string;
      version: string;
      biller_reference: string | null;
    }>(
      observer,
      `SELECT status, version, biller_reference FROM payments.payment WHERE id = $1`,
      [paymentId],
    );
    expect(finalPaymentRows[0]).toEqual({
      status: 'COMPLETED',
      version: '3',
      biller_reference: mockPayment.biller_reference,
    });
    expect(response.body).toEqual({
      id: paymentId,
      reference: mockPayment.reference,
      billerCode: 'ELECTROCO',
      serviceCode: 'postpaid',
      amount: '350.00',
      fee: '2.50',
      total: '352.50',
      currency: 'EGP',
      status: 'COMPLETED',
      billerReference: mockPayment.biller_reference,
    });

    const finalHistory = await rows<{
      payment_version: string;
      from_status: string;
      to_status: string;
      trigger_event: string;
    }>(
      observer,
      `SELECT payment_version, from_status, to_status, trigger_event
       FROM payments.payment_history
       WHERE payment_id = $1
       ORDER BY payment_version`,
      [paymentId],
    );
    expect(finalHistory).toHaveLength(3);
    expect(finalHistory[2]).toEqual({
      payment_version: '3',
      from_status: 'SENT_TO_BILLER',
      to_status: 'COMPLETED',
      trigger_event: 'BILLER_CONFIRMED',
    });

    const finalHold = await rows<{ status: string; captured_at: Date | null }>(
      observer,
      `SELECT status, captured_at FROM wallet.holds WHERE payment_id = $1`,
      [paymentId],
    );
    expect(finalHold[0]).toMatchObject({ status: 'CAPTURED' });
    expect(finalHold[0]?.captured_at).toBeInstanceOf(Date);

    const captureEntries = await ledgerEntriesForReference(
      observer,
      `capture:${paymentId}`,
    );
    expect(
      captureEntries.map(({ wallet_id: entryWallet, ...rest }) => ({
        walletId: entryWallet,
        ...rest,
      })),
    ).toEqual([
      {
        walletId,
        amount: '-352.50',
        bucket: 'HELD',
        entry_type: 'CHARGE',
        system_key: null,
      },
      {
        walletId: expect.any(String),
        amount: '2.50',
        bucket: 'AVAILABLE',
        entry_type: 'FEE_INCOME',
        system_key: 'platform:fee',
      },
      {
        walletId: expect.any(String),
        amount: '350.00',
        bucket: 'AVAILABLE',
        entry_type: 'CHARGE',
        system_key: `biller:${billerId}`,
      },
    ]);
    await expect(ledgerNet(observer, `capture:${paymentId}`)).resolves.toBe(
      '0.00',
    );

    await expect(customerBalances(observer)).resolves.toEqual({
      available: '647.50',
      held: '0.00',
      total: '647.50',
    });

    const systemWallets = await rows<{
      system_key: string;
      available: string;
    }>(
      observer,
      `SELECT w.system_key,
              coalesce(sum(le.amount), 0)::numeric(19,2) AS available
       FROM wallet.wallets w
       LEFT JOIN wallet.ledger_entries le
         ON le.wallet_id = w.id AND le.bucket = 'AVAILABLE'
       WHERE w.system_key IN ($1, 'platform:fee')
       GROUP BY w.system_key`,
      [`biller:${billerId}`],
    );
    expect(
      Object.fromEntries(
        systemWallets.map((row) => [row.system_key, row.available]),
      ),
    ).toEqual({
      [`biller:${billerId}`]: '350.00',
      'platform:fee': '2.50',
    });

    const finalAudit = await rows<{
      action: string;
      entity_id: string;
      actor_id: string | null;
      actor_type: string;
      details: Record<string, unknown>;
    }>(
      observer,
      `SELECT action, entity_id, actor_id, actor_type, details
       FROM audit.audit_log
       WHERE correlation_id = $1
       ORDER BY action`,
      [paymentId],
    );
    expect(finalAudit).toEqual([
      {
        action: 'fraud.account_limit.checked',
        entity_id: accountId,
        actor_id: null,
        actor_type: 'SYSTEM',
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
        details: {
          outcomeStatus: 'COMPLETED',
          source: 'SYNC',
          previousStatus: 'SENT_TO_BILLER',
          currentStatus: 'COMPLETED',
          version: 3,
          appliedTransitions: 1,
          billerReference: mockPayment.biller_reference,
          reason: null,
        },
      },
      {
        action: 'wallet.hold.captured',
        entity_id: holdId,
        actor_id: 'system:biller-outcome',
        actor_type: 'SYSTEM',
        details: {
          paymentId,
          walletId,
          billerId,
          billAmount: '350.00',
          fee: '2.50',
          commission: '0.00',
          platformFee: '2.50',
          agentWalletId: null,
        },
      },
      {
        action: 'wallet.hold.succeeded',
        entity_id: holdId,
        actor_id: accountId,
        actor_type: 'USER',
        details: {
          amount: '352.50',
          paymentId,
          walletId,
        },
      },
    ]);

    const outbox = await rows<{
      message_id: string;
      type: string;
      payload: Record<string, unknown>;
    }>(
      observer,
      `SELECT message_id, type, payload
       FROM messaging.outbox_messages
       WHERE payload->>'paymentId' = $1`,
      [paymentId],
    );
    expect(outbox).toEqual([
      {
        message_id: `payment-completed:${paymentId}`,
        type: 'payment.completed',
        payload: {
          paymentId,
          reference: mockPayment.reference,
          customerId: accountId,
          total: '352.50',
          billerReference: mockPayment.biller_reference,
        },
      },
    ]);

    const mockPayments = mock.db
      .prepare(
        `SELECT reference, status, account_ref, amount_piasters, biller_reference
         FROM payments WHERE biller = 'ELECTROCO'`,
      )
      .all() as Array<Record<string, unknown>>;
    expect(mockPayments).toHaveLength(1);
    expect(mockPayments[0]).toMatchObject({
      reference: mockPayment.reference,
      status: 'PAID',
      account_ref: METER_NUMBER,
      amount_piasters: 35000,
    });

    const payRequests = mock.db
      .prepare(
        `SELECT method, path, status
         FROM request_log
         WHERE biller = 'ELECTROCO' AND path = '/v1/payments'`,
      )
      .all() as Array<Record<string, unknown>>;
    expect(payRequests).toHaveLength(1);
    expect(payRequests[0]).toMatchObject({
      method: 'POST',
      path: '/v1/payments',
      status: 200,
    });

    const tableCountsBeforeReplay = await rows<{ table: string; count: string }>(
      observer,
      `SELECT 'payments' AS table, count(*)::text AS count FROM payments.payment WHERE customer_id = $1
       UNION ALL SELECT 'holds', count(*)::text FROM wallet.holds WHERE payment_id = $2
       UNION ALL SELECT 'ledger_transactions', count(*)::text FROM wallet.ledger_transactions
       UNION ALL SELECT 'audit', count(*)::text FROM audit.audit_log WHERE correlation_id = $2::text
       UNION ALL SELECT 'outbox', count(*)::text FROM messaging.outbox_messages WHERE payload->>'paymentId' = $2::text`,
      [accountId, paymentId],
    );

    const replay = await postPayment(requestBody, idempotencyKey);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(response.body);
    expect(replay.headers['idempotency-replayed']).toBe('true');

    const tableCountsAfterReplay = await rows<{ table: string; count: string }>(
      observer,
      `SELECT 'payments' AS table, count(*)::text AS count FROM payments.payment WHERE customer_id = $1
       UNION ALL SELECT 'holds', count(*)::text FROM wallet.holds WHERE payment_id = $2
       UNION ALL SELECT 'ledger_transactions', count(*)::text FROM wallet.ledger_transactions
       UNION ALL SELECT 'audit', count(*)::text FROM audit.audit_log WHERE correlation_id = $2::text
       UNION ALL SELECT 'outbox', count(*)::text FROM messaging.outbox_messages WHERE payload->>'paymentId' = $2::text`,
      [accountId, paymentId],
    );
    expect(tableCountsAfterReplay).toEqual(tableCountsBeforeReplay);

    expect(
      mock.db
        .prepare(`SELECT count(*) AS count FROM payments WHERE biller = 'ELECTROCO'`)
        .get(),
    ).toEqual({ count: 1 });
    expect(
      mock.db
        .prepare(
          `SELECT count(*) AS count FROM request_log WHERE biller = 'ELECTROCO' AND path = '/v1/payments'`,
        )
        .get(),
    ).toEqual({ count: 1 });
  });

  it('creates one payment and calls the biller once for concurrent duplicate requests with the same key (hard case 1)', async () => {
    const requestBody = {
      billerCode: 'ELECTROCO',
      serviceCode: 'postpaid',
      customerInputs: { meterNumber: SECOND_METER_NUMBER },
      inquiryId: randomUUID(),
    };
    const idempotencyKey = `pay-concurrent-${randomUUID()}`;

    const responses = await Promise.all([
      postPayment(requestBody, idempotencyKey),
      postPayment(requestBody, idempotencyKey),
    ]);

    // The duplicate either sees the completion (200 replay) or the provisional
    // in-flight response (202) while the first request is at the biller. It
    // must never create a second payment, a second biller call, or a 500.
    const statuses = responses.map((response) => response.status).sort();
    expect(statuses).toContain(200);
    expect(statuses.every((status) => status === 200 || status === 202)).toBe(
      true,
    );
    const completed = responses.find((response) => response.status === 200)!;
    expect(completed.body).toMatchObject({
      billerCode: 'ELECTROCO',
      serviceCode: 'postpaid',
      amount: '100.00',
      fee: '2.50',
      total: '102.50',
      currency: 'EGP',
      status: 'COMPLETED',
    });
    for (const response of responses) {
      expect(response.body.id).toBe(completed.body.id);
      expect(response.body.reference).toBe(completed.body.reference);
      if (response.status === 202) {
        expect(response.body).toMatchObject({
          status: 'UNKNOWN',
          billerReference: null,
        });
      } else {
        expect(response.body).toEqual(completed.body);
      }
    }

    const replayedFlags = responses.map(
      (response) => response.headers['idempotency-replayed'],
    );
    expect(replayedFlags.filter((flag) => flag === 'true')).toHaveLength(1);
    expect(replayedFlags.filter((flag) => flag === undefined)).toHaveLength(1);

    const paymentId = responses[0]!.body.id as string;
    const paymentRows = await rows<{ status: string; reference: string }>(
      observer,
      `SELECT status, reference FROM payments.payment WHERE customer_id = $1 AND id = $2`,
      [accountId, paymentId],
    );
    expect(paymentRows).toEqual([
      { status: 'COMPLETED', reference: completed.body.reference },
    ]);

    const holdRows = await rows(
      observer,
      `SELECT id FROM wallet.holds WHERE payment_id = $1 AND status = 'CAPTURED'`,
      [paymentId],
    );
    expect(holdRows).toHaveLength(1);

    for (const reference of [`hold:${paymentId}`, `capture:${paymentId}`]) {
      expect(
        await rows(
          observer,
          `SELECT id FROM wallet.ledger_transactions WHERE reference = $1`,
          [reference],
        ),
      ).toHaveLength(1);
    }

    expect(
      await rows(
        observer,
        `SELECT id FROM messaging.outbox_messages WHERE message_id = $1`,
        [`payment-completed:${paymentId}`],
      ),
    ).toHaveLength(1);

    const mockPaymentCount = mock.db
      .prepare(
        `SELECT count(*) AS count FROM payments WHERE biller = 'ELECTROCO' AND account_ref = ?`,
      )
      .get(SECOND_METER_NUMBER) as { count: number };
    expect(mockPaymentCount).toEqual({ count: 1 });
  });

  it('rejects reusing an idempotency key with a different request payload without a second payment or biller call (hard case 1 / T3)', async () => {
    await walletLedger.topUpWithCard({
      accountId,
      amount: '1000.00',
      actorId: accountId,
      idempotencyKey: `conflict-topup-${randomUUID()}`,
    });

    const firstBody = {
      billerCode: 'ELECTROCO',
      serviceCode: 'postpaid',
      customerInputs: { meterNumber: '10000002' },
      inquiryId: randomUUID(),
    };
    const idempotencyKey = `pay-conflict-${randomUUID()}`;

    const first = await postPayment(firstBody, idempotencyKey);
    expect(first.status).toBe(200);
    expect(first.body.status).toBe('COMPLETED');
    expect(first.headers['idempotency-replayed']).toBeUndefined();

    const counts = async () => {
      const [paymentCount] = await rows<{ count: string }>(
        observer,
        `SELECT count(*)::text AS count FROM payments.payment WHERE customer_id = $1`,
        [accountId],
      );
      const [ledgerCount] = await rows<{ count: string }>(
        observer,
        `SELECT count(*)::text AS count FROM wallet.ledger_transactions`,
      );
      const mockPayCount = mock.db
        .prepare(
          `SELECT count(*) AS count FROM request_log
           WHERE biller = 'ELECTROCO' AND path = '/v1/payments'`,
        )
        .get() as { count: number };
      return {
        payments: paymentCount?.count,
        ledgerTransactions: ledgerCount?.count,
        billerPayCalls: mockPayCount.count,
      };
    };

    const before = await counts();

    const conflict = await postPayment(
      {
        ...firstBody,
        customerInputs: { meterNumber: '10000003' },
      },
      idempotencyKey,
    );
    expect(conflict.status).toBe(409);
    expect(conflict.body).toMatchObject({
      statusCode: 409,
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
    expect(conflict.headers['idempotency-replayed']).toBeUndefined();

    expect(await counts()).toEqual(before);
  });

  it('accepts an open-amount payment with the client amount and rejects an amount on a fixed service', async () => {
    mock.db
      .prepare(
        `INSERT INTO bills (biller, account_ref, customer_name, amount_due_piasters, due_date, status)
         VALUES ('ELECTROCO', '10000005', 'Open Amount Customer', 10000, '2026-12-15', 'OPEN')`,
      )
      .run();

    await walletLedger.topUpWithCard({
      accountId,
      amount: '500.00',
      actorId: accountId,
      idempotencyKey: `open-amount-topup-${randomUUID()}`,
    });

    const fixedWithAmount = await postPayment(
      {
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        customerInputs: { meterNumber: '10000005' },
        amount: '100.00',
      },
      `pay-fixed-amount-${randomUUID()}`,
    );
    expect(fixedWithAmount.status).toBe(422);
    expect(fixedWithAmount.body).toMatchObject({
      statusCode: 422,
      code: 'PAYMENT_AMOUNT_NOT_ALLOWED',
    });

    const openPayment = await postPayment(
      {
        billerCode: 'ELECTROCO',
        serviceCode: 'custom_electricity',
        customerInputs: { meterNumber: '10000005' },
        amount: '100.00',
      },
      `pay-open-amount-${randomUUID()}`,
    );
    expect(openPayment.status, JSON.stringify(openPayment.body)).toBe(200);
    expect(openPayment.body).toMatchObject({
      billerCode: 'ELECTROCO',
      serviceCode: 'custom_electricity',
      amount: '100.00',
      fee: '2.50',
      total: '102.50',
      currency: 'EGP',
      status: 'COMPLETED',
    });

    const [paymentRow] = await rows<{
      amount: string;
      fee: string;
      total: string;
      status: string;
    }>(
      observer,
      `SELECT amount::text, fee::text, total::text, status
       FROM payments.payment WHERE reference = $1`,
      [openPayment.body.reference],
    );
    expect(paymentRow).toEqual({
      amount: '100.00',
      fee: '2.50',
      total: '102.50',
      status: 'COMPLETED',
    });

    const mockPayment = mock.db
      .prepare(
        `SELECT amount_piasters, status FROM payments
         WHERE biller = 'ELECTROCO' AND account_ref = ?`,
      )
      .get('10000005') as { amount_piasters: number; status: string };
    expect(mockPayment).toEqual({ amount_piasters: 10_000, status: 'PAID' });
  });

  it('returns 202 SENT_TO_BILLER for an accepted-pending open payment and keeps the hold active', async () => {
    const pendingAccountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email)
       VALUES ($1, 'customer', 'Pending Open Customer', $2)`,
      [pendingAccountId, `${pendingAccountId}@example.test`],
    );
    const pendingToken = (
      await tokenService.issue(pendingAccountId, {
        claims: { role: Role.Customer },
      })
    ).accessToken;
    await walletLedger.createWalletForAccount(pendingAccountId);
    await walletLedger.topUpWithCard({
      accountId: pendingAccountId,
      amount: '100.00',
      actorId: pendingAccountId,
      idempotencyKey: `pending-open-topup-${randomUUID()}`,
    });

    const response = await request(app.getHttpServer())
      .post('/v1/payments')
      .set('Authorization', `Bearer ${pendingToken}`)
      .set('Idempotency-Key', `pay-open-pending-${randomUUID()}`)
      .send({
        billerCode: 'TOPUPNET',
        serviceCode: 'airtime',
        customerInputs: { msisdn: '01012345678' },
        amount: '50.00',
      });

    expect(response.status, JSON.stringify(response.body)).toBe(202);
    expect(response.body).toMatchObject({
      billerCode: 'TOPUPNET',
      serviceCode: 'airtime',
      amount: '50.00',
      fee: '1.00',
      total: '51.00',
      currency: 'EGP',
      status: 'SENT_TO_BILLER',
      billerReference: null,
    });

    const [paymentRow] = await rows<{
      status: string;
      version: string;
      amount: string;
      fee: string;
      total: string;
    }>(
      observer,
      `SELECT status, version::text, amount::text, fee::text, total::text
       FROM payments.payment WHERE reference = $1`,
      [response.body.reference],
    );
    expect(paymentRow).toEqual({
      status: 'SENT_TO_BILLER',
      version: '2',
      amount: '50.00',
      fee: '1.00',
      total: '51.00',
    });

    const [hold] = await rows<{ status: string }>(
      observer,
      `SELECT status FROM wallet.holds WHERE payment_id = $1`,
      [response.body.id],
    );
    expect(hold).toEqual({ status: 'ACTIVE' });
  });
});
