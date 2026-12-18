import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import type { Envelope, PaymentFailed } from '@repo/contracts';
import { renderNotificationFromEnvelope } from '@repo/notifications';
import { Money } from '@repo/shared-kernel';
import { TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { Role } from '../src/common/auth/roles.enum.js';
import {
  PAYMENT_OUTCOME_HANDLER,
  Payment,
  PaymentTrigger,
  type BillerOutcomeHandler,
} from '../src/modules/payments/index.js';
import { DrizzlePaymentRepository } from '../src/modules/payments/infrastructure/drizzle-payment.repository.js';
import {
  WalletHoldService,
  WalletLedgerService,
} from '../src/modules/wallets/index.js';
import {
  createMockBillers,
  type MockBillersInstance,
} from '../../mock-billers/src/app.js';
import { loadConfig } from '../../mock-billers/src/config.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

const ACCOUNT_NUMBER = 'WA-100250';
const OPEN_BILL_ACCOUNT = 'WA-100245';
const MOCK_DELAY_MS = 1_500;

async function createMockBillersInstance(): Promise<MockBillersInstance> {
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

describe('AquaCo refusal path with real PostgreSQL (e2e)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let observer: Pool;
  let mock: MockBillersInstance;
  let tokenService: TokenService;
  let walletLedger: WalletLedgerService;
  let holds: WalletHoldService;
  let handler: BillerOutcomeHandler;
  let billerId: string;
  let serviceId: string;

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

  const walletBalances = async (client: Queryable) => {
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
    if (!balance) throw new Error('Wallet balance query returned no row.');
    return balance;
  };

  const ledgerEntriesForReference = (client: Queryable, reference: string) =>
    rows<{
      amount: string;
      bucket: string;
      entry_type: string;
      wallet_id: string;
      hold_id: string | null;
      payment_id: string | null;
    }>(
      client,
      `SELECT le.amount, le.bucket, le.entry_type, le.wallet_id, le.hold_id, le.payment_id
       FROM wallet.ledger_entries le
       JOIN wallet.ledger_transactions lt ON lt.id = le.ledger_transaction_id
       WHERE lt.reference = $1
       ORDER BY le.amount::numeric, le.entry_type`,
      [reference],
    );

  const ledgerNet = async (client: Queryable, reference: string) => {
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
    accountNumber: string,
    timeoutMs = 5_000,
  ): Promise<{ reference: string; status: string; error_code: string | null }> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const row = mock.db
        .prepare(
          `SELECT reference, status, error_code
           FROM payments
           WHERE biller = 'AQUACO' AND account_ref = ?`,
        )
        .get(accountNumber) as
        | { reference: string; status: string; error_code: string | null }
        | undefined;
      if (row) return row;
      await new Promise((resolveWait) => setTimeout(resolveWait, 20));
    }
    throw new Error('The AquaCo mock never received the payment.');
  };

  const arrangeBehavior = async (body: Record<string, unknown>) => {
    const response = await fetch(controlUrl('/__control/behaviors'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(201);
  };

  beforeAll(async () => {
    mock = await createMockBillersInstance();
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });

    setEnv('DATABASE_URL', testDb.connectionUri);
    setEnv('AQUACO_BASE_URL', `http://127.0.0.1:${mock.ports.aquaco}`);
    setEnv('AQUACO_TIMEOUT_MS', '10000');
    setEnv('ELECTROCO_BASE_URL', `http://127.0.0.1:${mock.ports.electroco}`);
    setEnv('TOPUPNET_BASE_URL', `http://127.0.0.1:${mock.ports.topupnet}`);
    setEnv('RABBITMQ_URL', '');

    accountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email)
       VALUES ($1, 'customer', 'AquaCo Refusal Customer', $2)`,
      [accountId, `${accountId}@example.test`],
    );

    const biller = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.billers (code, name, protocol, is_active)
       VALUES ('AQUACO', 'AquaCo', 'SOAP_XML', true)
       RETURNING id`,
    );
    billerId = biller.rows[0]!.id;

    const service = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.biller_services
         (biller_id, code, name, category, min_amount, max_amount, is_active)
       VALUES ($1, 'postpaid', 'Postpaid water', 'WATER', 5.00, 1000.00, true)
       RETURNING id`,
      [billerId],
    );
    serviceId = service.rows[0]!.id;

    await testDb.pool.query(
      `INSERT INTO catalog.input_fields
         (service_id, name, label, validation_regex, is_required, is_active)
       VALUES ($1, 'accountNumber', 'Account number', '^WA-\\d{6}$', true, true)`,
      [serviceId],
    );

    await testDb.pool.query(
      `INSERT INTO fees.fee_policies (biller_id, category, strategy_type, config, is_active)
       VALUES (NULL, 'WATER', 'FIXED', '{"fee":"2.50"}'::jsonb, true)`,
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
    holds = app.get(WalletHoldService);
    handler = app.get<BillerOutcomeHandler>(PAYMENT_OUTCOME_HANDLER);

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

  it('refuses a suspended AquaCo account, releases the hold once and exposes the safe reason', async () => {
    await expect(walletLedger.getWalletBalances(accountId)).resolves.toMatchObject(
      {
        available: '1000.00',
        held: '0.00',
        total: '1000.00',
      },
    );

    await arrangeBehavior({
      biller: 'AQUACO',
      operation: 'pay',
      account_ref: ACCOUNT_NUMBER,
      delay_mode: 'after',
      delay_ms: MOCK_DELAY_MS,
      remaining: 1,
    });

    const body = {
      billerCode: 'AQUACO',
      serviceCode: 'postpaid',
      customerInputs: { accountNumber: ACCOUNT_NUMBER },
    };
    const idempotencyKey = `aquaco-refusal-${randomUUID()}`;

    let settled = false;
    const responsePromise = postPayment(body, idempotencyKey).then(
      (response) => {
        settled = true;
        return response;
      },
    );

    const mockPayment = await waitForMockPayment(ACCOUNT_NUMBER);
    expect(mockPayment.reference).toBeTruthy();

    const inFlight = await rows<{
      id: string;
      reference: string;
      status: string;
      version: string;
      failure_code: string | null;
      biller_failure_code: string | null;
    }>(
      observer,
      `SELECT id, reference, status, version, failure_code, biller_failure_code
       FROM payments.payment WHERE reference = $1`,
      [mockPayment.reference],
    );
    expect(inFlight).toHaveLength(1);
    const paymentId = inFlight[0]!.id;
    expect(inFlight[0]).toMatchObject({
      reference: mockPayment.reference,
      status: 'SENT_TO_BILLER',
      version: '2',
      failure_code: null,
      biller_failure_code: null,
    });

    const activeHold = await rows<{
      id: string;
      status: string;
      amount: string;
      wallet_id: string;
    }>(
      observer,
      `SELECT id, status, amount, wallet_id FROM wallet.holds WHERE payment_id = $1`,
      [paymentId],
    );
    expect(activeHold).toEqual([
      {
        id: expect.any(String),
        status: 'ACTIVE',
        amount: '62.50',
        wallet_id: walletId,
      },
    ]);
    const holdId = activeHold[0]!.id;
    await expect(walletBalances(observer)).resolves.toEqual({
      available: '937.50',
      held: '62.50',
      total: '1000.00',
    });
    expect(
      await rows(
        observer,
        `SELECT id FROM wallet.ledger_transactions WHERE reference = $1`,
        [`release:${paymentId}`],
      ),
    ).toHaveLength(0);
    expect(settled).toBe(false);

    const response = await responsePromise;
    expect(response.status).toBe(422);
    expect(response.body).toEqual({
      code: 'BILLER_ACCOUNT_SUSPENDED',
      message: 'That account is suspended at the biller.',
      timestamp: expect.any(String),
      payment: {
        id: paymentId,
        reference: mockPayment.reference,
        billerCode: 'AQUACO',
        serviceCode: 'postpaid',
        amount: '60.00',
        fee: '2.50',
        total: '62.50',
        currency: 'EGP',
        status: 'REFUNDED',
        failureCode: 'BILLER_ACCOUNT_SUSPENDED',
        failureReason: 'That account is suspended at the biller.',
        billerReference: null,
      },
    });

    const finalPayment = await rows<{
      status: string;
      version: string;
      failure_reason: string | null;
      failure_code: string | null;
      biller_failure_code: string | null;
      biller_reference: string | null;
    }>(
      observer,
      `SELECT status, version, failure_reason, failure_code, biller_failure_code, biller_reference
       FROM payments.payment WHERE id = $1`,
      [paymentId],
    );
    expect(finalPayment).toEqual([
      {
        status: 'REFUNDED',
        version: '4',
        failure_reason: 'That account is suspended at the biller.',
        failure_code: 'BILLER_ACCOUNT_SUSPENDED',
        biller_failure_code: 'AQ-106',
        biller_reference: null,
      },
    ]);

    const history = await rows<{
      payment_version: string;
      from_status: string;
      to_status: string;
      trigger_event: string;
      note: string | null;
      metadata: Record<string, unknown>;
    }>(
      observer,
      `SELECT payment_version, from_status, to_status, trigger_event, note, metadata
       FROM payments.payment_history WHERE payment_id = $1
       ORDER BY payment_version`,
      [paymentId],
    );
    expect(history).toHaveLength(4);
    expect(history.slice(-2)).toEqual([
      {
        payment_version: '3',
        from_status: 'SENT_TO_BILLER',
        to_status: 'FAILED',
        trigger_event: 'BILLER_REFUSED',
        note: 'That account is suspended at the biller.',
        metadata: {
          source: 'SYNC',
          failureCode: 'BILLER_ACCOUNT_SUSPENDED',
        },
      },
      {
        payment_version: '4',
        from_status: 'FAILED',
        to_status: 'REFUNDED',
        trigger_event: 'HOLD_RELEASED',
        note: 'That account is suspended at the biller.',
        metadata: {
          source: 'SYNC',
          failureCode: 'BILLER_ACCOUNT_SUSPENDED',
        },
      },
    ]);

    const finalHold = await rows<{
      status: string;
      captured_at: Date | null;
      released_at: Date | null;
    }>(
      observer,
      `SELECT status, captured_at, released_at FROM wallet.holds WHERE id = $1`,
      [holdId],
    );
    expect(finalHold[0]).toMatchObject({ status: 'RELEASED' });
    expect(finalHold[0]?.captured_at).toBeNull();
    expect(finalHold[0]?.released_at).toBeInstanceOf(Date);

    await expect(walletBalances(observer)).resolves.toEqual({
      available: '1000.00',
      held: '0.00',
      total: '1000.00',
    });

    const releaseEntries = await ledgerEntriesForReference(
      observer,
      `release:${paymentId}`,
    );
    expect(releaseEntries).toEqual([
      {
        amount: '-62.50',
        bucket: 'HELD',
        entry_type: 'HOLD_RELEASE',
        wallet_id: walletId,
        hold_id: holdId,
        payment_id: paymentId,
      },
      {
        amount: '62.50',
        bucket: 'AVAILABLE',
        entry_type: 'HOLD_RELEASE',
        wallet_id: walletId,
        hold_id: holdId,
        payment_id: paymentId,
      },
    ]);
    await expect(ledgerNet(observer, `release:${paymentId}`)).resolves.toBe(
      '0.00',
    );
    expect(
      await rows(
        observer,
        `SELECT id FROM wallet.ledger_transactions WHERE reference = $1`,
        [`capture:${paymentId}`],
      ),
    ).toHaveLength(0);

    const paymentEntries = await rows<{
      entry_type: string;
      amount: string;
    }>(
      observer,
      `SELECT entry_type, amount::text AS amount
       FROM wallet.ledger_entries
       WHERE payment_id = $1
       ORDER BY entry_type, amount`,
      [paymentId],
    );
    expect(
      paymentEntries.some((entry) =>
        ['CHARGE', 'FEE_INCOME', 'COMMISSION'].includes(entry.entry_type),
      ),
    ).toBe(false);

    const audit = await rows<{
      action: string;
      reason: string | null;
      details: Record<string, unknown>;
    }>(
      observer,
      `SELECT action, reason, details
       FROM audit.audit_log WHERE correlation_id = $1
       ORDER BY action`,
      [paymentId],
    );
    expect(audit.find((entry) => entry.action === 'payment.outcome.applied')).toMatchObject({
      reason: 'That account is suspended at the biller.',
      details: {
        outcomeStatus: 'FAILED',
        source: 'SYNC',
        previousStatus: 'SENT_TO_BILLER',
        currentStatus: 'REFUNDED',
        version: 4,
        appliedTransitions: 2,
        failureCode: 'BILLER_ACCOUNT_SUSPENDED',
        billerReasonCode: 'AQ-106',
      },
    });
    expect(audit.filter((entry) => entry.action === 'wallet.hold.released')).toHaveLength(1);
    expect(audit.filter((entry) => entry.action === 'payment.outcome.applied')).toHaveLength(1);

    const outbox = await rows<{
      message_id: string;
      type: string;
      payload: Record<string, unknown>;
      occurred_at: Date;
    }>(
      observer,
      `SELECT message_id, type, payload, occurred_at
       FROM messaging.outbox_messages WHERE payload->>'paymentId' = $1`,
      [paymentId],
    );
    expect(outbox).toEqual([
      {
        message_id: `payment-failed:${paymentId}`,
        type: 'payment.failed',
        payload: {
          paymentId,
          reference: mockPayment.reference,
          customerId: accountId,
          total: '62.50',
          reason: 'That account is suspended at the biller.',
          failureCode: 'BILLER_ACCOUNT_SUSPENDED',
        },
        occurred_at: expect.any(Date),
      },
    ]);

    // Hard case 3 / FR-22: the persisted outbox event renders the SMS that
    // tells the customer the refusal reason.
    const failedEnvelope: Envelope<PaymentFailed> = {
      messageId: outbox[0]!.message_id,
      type: 'payment.failed',
      version: 1,
      occurredAt: outbox[0]!.occurred_at.toISOString(),
      payload: outbox[0]!.payload as unknown as PaymentFailed,
    };
    const renderedSms = renderNotificationFromEnvelope(failedEnvelope, 'sms');
    expect(renderedSms).toMatchObject({
      templateCode: 'PAYMENT_FAILED_SMS',
      eventType: 'payment.failed',
      channel: 'sms',
    });
    expect(renderedSms.message).toContain(
      `PayLink: Payment ${mockPayment.reference} of 62.50 EGP failed.`,
    );
    expect(renderedSms.message).toContain(
      'Reason: That account is suspended at the biller.',
    );
    expect(renderedSms.message).toContain(
      'Any held funds have been released.',
    );

    const mockPaymentRow = mock.db
      .prepare(
        `SELECT status, error_code FROM payments
         WHERE biller = 'AQUACO' AND reference = ?`,
      )
      .get(mockPayment.reference) as
      | { status: string; error_code: string | null }
      | undefined;
    expect(mockPaymentRow).toEqual({ status: 'REFUSED', error_code: 'AQ-106' });
    const payRequests = mock.db
      .prepare(
        `SELECT id FROM request_log
         WHERE biller = 'AQUACO' AND path = '/ws' AND body LIKE '%PayBillRequest%'`,
      )
      .all();
    expect(payRequests).toHaveLength(1);

    // Detail lookup returns the same persisted safe reason and history.
    const detail = await request(app.getHttpServer())
      .get(`/v1/payments/${mockPayment.reference}`)
      .set('Authorization', `Bearer ${token}`);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({
      id: paymentId,
      reference: mockPayment.reference,
      status: 'REFUNDED',
      failureCode: 'BILLER_ACCOUNT_SUSPENDED',
      failureReason: 'That account is suspended at the biller.',
      billerReference: null,
    });
    expect(
      detail.body.history.map((entry: { toStatus: string }) => entry.toStatus),
    ).toEqual(['INITIATED', 'FUNDS_HELD', 'SENT_TO_BILLER', 'FAILED', 'REFUNDED']);

    // Replaying the same idempotency key returns the original refusal and adds no rows.
    const replay = await postPayment(body, idempotencyKey);
    expect(replay.status).toBe(422);
    expect(replay.body).toEqual(response.body);

    const outcome = {
      paymentId,
      reference: mockPayment.reference,
      status: 'FAILED' as const,
      reason: 'That account is suspended at the biller.',
      failureCode: 'BILLER_ACCOUNT_SUSPENDED' as const,
      billerReasonCode: 'AQ-106',
      source: 'SYNC' as const,
    };
    const duplicates = await Promise.all([
      handler.applyBillerOutcome(outcome),
      handler.applyBillerOutcome(outcome),
    ]);
    expect(duplicates.map((result) => result.disposition)).toEqual([
      'IGNORED',
      'IGNORED',
    ]);
    expect(duplicates.map((result) => result.reason)).toEqual([
      'DUPLICATE',
      'DUPLICATE',
    ]);
    const sequential = await handler.applyBillerOutcome(outcome);
    expect(sequential).toMatchObject({
      disposition: 'IGNORED',
      reason: 'DUPLICATE',
      currentStatus: 'REFUNDED',
    });

    expect(
      await rows(
        observer,
        `SELECT id FROM wallet.ledger_transactions WHERE reference = $1`,
        [`release:${paymentId}`],
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        observer,
        `SELECT id FROM audit.audit_log
         WHERE entity_id = $1 AND action = 'payment.outcome.applied'`,
        [paymentId],
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        observer,
        `SELECT id FROM audit.audit_log
         WHERE entity_id = $1 AND action = 'wallet.hold.released'`,
        [holdId],
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        observer,
        `SELECT id FROM messaging.outbox_messages WHERE payload->>'paymentId' = $1`,
        [paymentId],
      ),
    ).toHaveLength(1);
    await expect(walletBalances(observer)).resolves.toEqual({
      available: '1000.00',
      held: '0.00',
      total: '1000.00',
    });
  });

  it('applies concurrent duplicate refusals once on a non-final payment', async () => {
    const clock = { now: () => new Date() };
    const payment = Payment.create(
      {
        id: randomUUID(),
        reference: `PAY-${randomUUID().toUpperCase()}`,
        customerId: accountId,
        payingAccountId: accountId,
        payingWalletId: walletId,
        billerId,
        serviceId,
        amount: new Money('60.00', 'EGP'),
        fee: new Money('2.50', 'EGP'),
        commission: new Money('0.00', 'EGP'),
        total: new Money('62.50', 'EGP'),
      },
      clock,
    );
    payment.apply(PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE);
    payment.apply(PaymentTrigger.REQUEST_SENT_TO_BILLER);

    const repository = new DrizzlePaymentRepository(testDb.db, clock);
    await repository.create(payment);
    await holds.holdFunds({
      paymentId: payment.id,
      walletId,
      amount: '62.50',
      actorId: accountId,
      actorType: 'USER',
      correlationId: payment.id,
    });
    await expect(walletBalances(observer)).resolves.toEqual({
      available: '937.50',
      held: '62.50',
      total: '1000.00',
    });

    const outcome = {
      paymentId: payment.id,
      reference: payment.reference,
      status: 'FAILED' as const,
      reason: 'That account is suspended at the biller.',
      failureCode: 'BILLER_ACCOUNT_SUSPENDED' as const,
      billerReasonCode: 'AQ-106',
      source: 'SYNC' as const,
    };
    const results = await Promise.all([
      handler.applyBillerOutcome(outcome),
      handler.applyBillerOutcome(outcome),
    ]);

    expect(results.map((result) => result.disposition).sort()).toEqual([
      'APPLIED',
      'IGNORED',
    ]);
    expect(results.map((result) => result.currentStatus)).toEqual([
      'REFUNDED',
      'REFUNDED',
    ]);
    expect(
      await rows(
        observer,
        `SELECT id FROM wallet.ledger_transactions WHERE reference = $1`,
        [`release:${payment.id}`],
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        observer,
        `SELECT id FROM audit.audit_log
         WHERE entity_id = $1 AND action = 'payment.outcome.applied'`,
        [payment.id],
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        observer,
        `SELECT id FROM messaging.outbox_messages WHERE payload->>'paymentId' = $1`,
        [payment.id],
      ),
    ).toHaveLength(1);
    await expect(walletBalances(observer)).resolves.toEqual({
      available: '1000.00',
      held: '0.00',
      total: '1000.00',
    });
  });

  it('falls back safely for an unmapped biller refusal code while keeping the raw code', async () => {
    await arrangeBehavior({
      biller: 'AQUACO',
      operation: 'pay',
      account_ref: OPEN_BILL_ACCOUNT,
      fail_with: 'AQ-999',
      remaining: 1,
    });

    const response = await postPayment(
      {
        billerCode: 'AQUACO',
        serviceCode: 'postpaid',
        customerInputs: { accountNumber: OPEN_BILL_ACCOUNT },
      },
      `aquaco-unknown-${randomUUID()}`,
    );

    expect(response.status).toBe(422);
    expect(response.body).toMatchObject({
      code: 'BILLER_REFUSED',
      message: 'The biller refused this payment.',
      payment: {
        status: 'REFUNDED',
        failureCode: 'BILLER_REFUSED',
        failureReason: 'The biller refused this payment.',
      },
    });

    const paymentId = response.body.payment.id as string;
    const [payment] = await rows<{
      failure_code: string;
      biller_failure_code: string;
      failure_reason: string;
    }>(
      observer,
      `SELECT failure_code, biller_failure_code, failure_reason
       FROM payments.payment WHERE id = $1`,
      [paymentId],
    );
    expect(payment).toEqual({
      failure_code: 'BILLER_REFUSED',
      biller_failure_code: 'AQ-999',
      failure_reason: 'The biller refused this payment.',
    });
    await expect(walletBalances(observer)).resolves.toEqual({
      available: '1000.00',
      held: '0.00',
      total: '1000.00',
    });
  });
});
