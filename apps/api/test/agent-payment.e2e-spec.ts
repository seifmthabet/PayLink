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
const ADAPTER_TIMEOUT_MS = 2_000;
const MOCK_TIMEOUT_DELAY_MS = 3_000;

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

describe('Agent payment on behalf of customer (e2e)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let observer: Pool;
  let mock: MockBillersInstance;
  let tokenService: TokenService;
  let walletLedger: WalletLedgerService;

  let agentId: string;
  let agentWalletId: string;
  let agentToken: string;

  let customerId: string;
  let customerWalletId: string;
  let customerToken: string;

  let unassociatedCustomerId: string;
  let billerId: string;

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

  const postAgentPayment = (
    body: unknown,
    idempotencyKey: string,
    authToken: string = agentToken,
  ) =>
    request(app.getHttpServer())
      .post('/v1/agent/payments')
      .set('Authorization', `Bearer ${authToken}`)
      .set('Idempotency-Key', idempotencyKey)
      .send(body as object);

  const walletBalances = async (client: Queryable, walletId: string) => {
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
    // Configure tight basic limits so we can verify singlePaymentLimit and dailyLimit on paying account.
    setEnv('LIMITS_BASIC_SINGLE_PAYMENT', '400.00');
    setEnv('LIMITS_BASIC_DAILY', '600.00');
    setEnv('LIMITS_VERIFIED_SINGLE_PAYMENT', '1000.00');
    setEnv('LIMITS_VERIFIED_DAILY', '2000.00');

    agentId = randomUUID();
    customerId = randomUUID();
    unassociatedCustomerId = randomUUID();

    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email, phone, status, verification_level)
       VALUES
         ($1, 'agent', 'Agent One', $4, '+201000000001', 'active', 'basic'),
         ($2, 'customer', 'Associated Customer', $5, '+201000000002', 'active', 'verified'),
         ($3, 'customer', 'Unassociated Customer', $6, '+201000000003', 'active', 'verified')`,
      [
        agentId,
        customerId,
        unassociatedCustomerId,
        `${agentId}@example.test`,
        `${customerId}@example.test`,
        `${unassociatedCustomerId}@example.test`,
      ],
    );

    await testDb.pool.query(
      `INSERT INTO accounts.agent_customer_associations (agent_id, customer_id, status)
       VALUES ($1, $2, 'active')`,
      [agentId, customerId],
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
       VALUES ($1, 'postpaid', 'Postpaid electricity', 'ELECTRICITY', 5.00, 1000.00, true)
       RETURNING id`,
      [billerId],
    );

    await testDb.pool.query(
      `INSERT INTO catalog.input_fields
         (service_id, name, label, validation_regex, is_required, is_active)
       VALUES ($1, 'meterNumber', 'Meter number', '^\\d{8}$', true, true)`,
      [service.rows[0]!.id],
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

    agentToken = (
      await tokenService.issue(agentId, { claims: { role: Role.Agent } })
    ).accessToken;
    customerToken = (
      await tokenService.issue(customerId, { claims: { role: Role.Customer } })
    ).accessToken;

    const createdAgentWallet = await walletLedger.createWalletForAccount(agentId);
    await testDb.pool.query(
      `UPDATE wallet.wallets SET wallet_type = 'AGENT' WHERE id = $1`,
      [createdAgentWallet.id],
    );
    agentWalletId = createdAgentWallet.id;

    const createdCustomerWallet =
      await walletLedger.createWalletForAccount(customerId);
    customerWalletId = createdCustomerWallet.id;

    await walletLedger.topUpWithCard({
      accountId: agentId,
      amount: '1500.00',
      actorId: agentId,
      idempotencyKey: `seed-${agentId}`,
    });
    await walletLedger.topUpWithCard({
      accountId: customerId,
      amount: '1000.00',
      actorId: customerId,
      idempotencyKey: `seed-${customerId}`,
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

  it('rejects unauthenticated, non-agent, untrusted body fields, and unassociated customers', async () => {
    const anon = await request(app.getHttpServer())
      .post('/v1/agent/payments')
      .set('Idempotency-Key', `anon-${randomUUID()}`)
      .send({
        customerId,
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        customerInputs: { meterNumber: METER_NUMBER },
      });
    expect(anon.status).toBe(401);

    const asCustomer = await postAgentPayment(
      {
        customerId,
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        customerInputs: { meterNumber: METER_NUMBER },
      },
      `cust-role-${randomUUID()}`,
      customerToken,
    );
    expect(asCustomer.status).toBe(403);

    const tamperedBody = await postAgentPayment(
      {
        customerId,
        agentId: randomUUID(),
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        customerInputs: { meterNumber: METER_NUMBER },
      },
      `tampered-${randomUUID()}`,
    );
    expect(tamperedBody.status).toBe(400);

    const unassociated = await postAgentPayment(
      {
        customerId: unassociatedCustomerId,
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        customerInputs: { meterNumber: METER_NUMBER },
      },
      `unassoc-${randomUUID()}`,
    );
    const unknownTarget = await postAgentPayment(
      {
        customerId: randomUUID(),
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        customerInputs: { meterNumber: METER_NUMBER },
      },
      `missing-${randomUUID()}`,
    );
    expect(unassociated.status).toBe(404);
    expect(unknownTarget.status).toBe(404);
    expect(unassociated.body.code).toBe('AGENT_CUSTOMER_NOT_FOUND');
    expect(unknownTarget.body.code).toBe('AGENT_CUSTOMER_NOT_FOUND');
  });

  it('completes agent payment from agent AGENT wallet, credits commission on COMPLETED, finalizes limit, and replays idempotently', async () => {
    const key = `agent-happy-${randomUUID()}`;
    const body = {
      customerId,
      billerCode: 'ELECTROCO',
      serviceCode: 'postpaid',
      customerInputs: { meterNumber: METER_NUMBER },
    };

    const res = await postAgentPayment(body, key);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: expect.any(String),
      reference: expect.any(String),
      billerCode: 'ELECTROCO',
      serviceCode: 'postpaid',
      amount: '350.00',
      fee: '2.50',
      commission: '1.00',
      total: '352.50',
      currency: 'EGP',
      status: 'COMPLETED',
      billerReference: expect.any(String),
    });

    const paymentId = res.body.id as string;

    const [paymentRow] = await rows<{
      customer_id: string;
      agent_id: string;
      paying_account_id: string;
      paying_wallet_id: string;
      agent_wallet_id: string;
      commission: string;
      status: string;
    }>(
      observer,
      `SELECT customer_id, agent_id, paying_account_id, paying_wallet_id, agent_wallet_id, commission, status
       FROM payments.payment WHERE id = $1`,
      [paymentId],
    );
    expect(paymentRow).toEqual({
      customer_id: customerId,
      agent_id: agentId,
      paying_account_id: agentId,
      paying_wallet_id: agentWalletId,
      agent_wallet_id: agentWalletId,
      commission: '1.00',
      status: 'COMPLETED',
    });

    // Customer wallet was never touched; agent wallet debited 352.50 and credited 1.00 commission = 1148.50.
    await expect(walletBalances(observer, customerWalletId)).resolves.toEqual({
      available: '1000.00',
      held: '0.00',
      total: '1000.00',
    });
    await expect(walletBalances(observer, agentWalletId)).resolves.toEqual({
      available: '1148.50',
      held: '0.00',
      total: '1148.50',
    });

    const [reservation] = await rows<{
      account_id: string;
      status: string;
      amount: string;
    }>(
      observer,
      `SELECT account_id, status, amount
       FROM fraud.account_limit_reservations
       WHERE payment_id = $1`,
      [paymentId],
    );
    expect(reservation).toEqual({
      account_id: agentId,
      status: 'FINALIZED',
      amount: '350.00',
    });

    const replay = await postAgentPayment(body, key);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(res.body);
  });

  it('keeps timeout payment UNKNOWN with active hold/limit reservation and zero commission', async () => {
    mock.db
      .prepare(
        `INSERT OR REPLACE INTO bills (biller, account_ref, customer_name, amount_due_piasters, status)
         VALUES ('ELECTROCO', '10000097', 'Timeout Customer', 15000, 'OPEN')`,
      )
      .run();

    // Re-seed biller behavior to delay 3s (exceeds 2s timeout) and use meter 10000097.
    await fetch(controlUrl('/__control/behaviors'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        biller: 'ELECTROCO',
        operation: 'pay',
        account_ref: '10000097',
        delay_mode: 'after',
        delay_ms: MOCK_TIMEOUT_DELAY_MS,
        remaining: 1,
      }),
    });

    const key = `agent-timeout-${randomUUID()}`;
    const res = await postAgentPayment(
      {
        customerId,
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        customerInputs: { meterNumber: '10000097' },
      },
      key,
    );

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({
      status: 'UNKNOWN',
      commission: '0.00',
      billerReference: null,
    });

    const paymentId = res.body.id as string;
    const [hold] = await rows<{ status: string }>(
      observer,
      `SELECT status FROM wallet.holds WHERE payment_id = $1`,
      [paymentId],
    );
    expect(hold?.status).toBe('ACTIVE');

    const [reservation] = await rows<{ status: string; account_id: string }>(
      observer,
      `SELECT status, account_id FROM fraud.account_limit_reservations WHERE payment_id = $1`,
      [paymentId],
    );
    expect(reservation).toEqual({
      status: 'ACTIVE',
      account_id: agentId,
    });

    // Wait for mock's delayed response to finish so mock stays clean.
    await new Promise((resolveWait) => setTimeout(resolveWait, 1_500));
  });

  it('enforces dailyLimit on the paying agent account even when customer has higher verified limit', async () => {
    mock.db
      .prepare(
        `INSERT OR REPLACE INTO bills (biller, account_ref, customer_name, amount_due_piasters, status)
         VALUES ('ELECTROCO', '10000098', 'Daily Limit Customer', 15000, 'OPEN')`,
      )
      .run();

    // Agent basic dailyLimit = 600.00; 350.00 FINALIZED + 150.00 ACTIVE = 500.00 used.
    // Another 150.00 bill (meter 10000098) = 650.00 > 600.00 -> must fail 409 ACCOUNT_LIMIT_EXCEEDED
    // even though customer is verified (2000.00 dailyLimit).
    const res = await postAgentPayment(
      {
        customerId,
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        customerInputs: { meterNumber: '10000098' },
      },
      `agent-daily-limit-${randomUUID()}`,
    );

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ACCOUNT_LIMIT_EXCEEDED');
  });

  it('enforces singlePaymentLimit on the paying agent account before hold', async () => {
    const secondAgentId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email, status, verification_level)
       VALUES ($1, 'agent', 'Basic Agent 2', $2, 'active', 'basic')`,
      [secondAgentId, `${secondAgentId}@example.test`],
    );
    await testDb.pool.query(
      `INSERT INTO accounts.agent_customer_associations (agent_id, customer_id, status)
       VALUES ($1, $2, 'active')`,
      [secondAgentId, customerId],
    );
    const w2 = await walletLedger.createWalletForAccount(secondAgentId);
    await testDb.pool.query(
      `UPDATE wallet.wallets SET wallet_type = 'AGENT' WHERE id = $1`,
      [w2.id],
    );
    await walletLedger.topUpWithCard({
      accountId: secondAgentId,
      amount: '1500.00',
      actorId: secondAgentId,
      idempotencyKey: `seed-${secondAgentId}`,
    });
    const token2 = (
      await tokenService.issue(secondAgentId, { claims: { role: Role.Agent } })
    ).accessToken;

    mock.db
      .prepare(
        `INSERT OR REPLACE INTO bills (biller, account_ref, customer_name, amount_due_piasters, status)
         VALUES ('ELECTROCO', '10000099', 'Over Single Limit', 45000, 'OPEN')`,
      )
      .run();

    const res = await postAgentPayment(
      {
        customerId,
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        customerInputs: { meterNumber: '10000099' },
      },
      `single-limit-${randomUUID()}`,
      token2,
    );

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('SINGLE_PAYMENT_LIMIT_EXCEEDED');
    await expect(walletBalances(observer, w2.id)).resolves.toEqual({
      available: '1500.00',
      held: '0.00',
      total: '1500.00',
    });
  });

  it('rejects agent without an AGENT wallet before creating a payment or hold', async () => {
    const misconfiguredAgentId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email, status, verification_level)
       VALUES ($1, 'agent', 'Misconfigured Agent', $2, 'active', 'verified')`,
      [misconfiguredAgentId, `${misconfiguredAgentId}@example.test`],
    );
    await testDb.pool.query(
      `INSERT INTO accounts.agent_customer_associations (agent_id, customer_id, status)
       VALUES ($1, $2, 'active')`,
      [misconfiguredAgentId, customerId],
    );
    await walletLedger.createWalletForAccount(misconfiguredAgentId); // default CUSTOMER wallet
    const badToken = (
      await tokenService.issue(misconfiguredAgentId, {
        claims: { role: Role.Agent },
      })
    ).accessToken;

    const res = await postAgentPayment(
      {
        customerId,
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        customerInputs: { meterNumber: METER_NUMBER },
      },
      `non-agent-wallet-${randomUUID()}`,
      badToken,
    );

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('AGENT_WALLET_REQUIRED');
  });

  it('releases hold and paying-account limit reservation with zero commission when ElectroCo refuses', async () => {
    const thirdAgentId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email, status, verification_level)
       VALUES ($1, 'agent', 'Refusal Agent', $2, 'active', 'verified')`,
      [thirdAgentId, `${thirdAgentId}@example.test`],
    );
    await testDb.pool.query(
      `INSERT INTO accounts.agent_customer_associations (agent_id, customer_id, status)
       VALUES ($1, $2, 'active')`,
      [thirdAgentId, customerId],
    );
    const w3 = await walletLedger.createWalletForAccount(thirdAgentId);
    await testDb.pool.query(
      `UPDATE wallet.wallets SET wallet_type = 'AGENT' WHERE id = $1`,
      [w3.id],
    );
    await walletLedger.topUpWithCard({
      accountId: thirdAgentId,
      amount: '1500.00',
      actorId: thirdAgentId,
      idempotencyKey: `seed-${thirdAgentId}`,
    });
    const token3 = (
      await tokenService.issue(thirdAgentId, { claims: { role: Role.Agent } })
    ).accessToken;

    mock.db
      .prepare(
        `INSERT OR REPLACE INTO bills (biller, account_ref, customer_name, amount_due_piasters, status)
         VALUES ('ELECTROCO', '10000096', 'Refused Customer', 20000, 'OPEN')`,
      )
      .run();
    await fetch(controlUrl('/__control/behaviors'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        biller: 'ELECTROCO',
        operation: 'pay',
        account_ref: '10000096',
        fail_with: 'ACCOUNT_SUSPENDED',
        remaining: 1,
      }),
    });

    const key = `agent-refused-${randomUUID()}`;
    const body = {
      customerId,
      billerCode: 'ELECTROCO',
      serviceCode: 'postpaid',
      customerInputs: { meterNumber: '10000096' },
    };

    const res = await postAgentPayment(body, key, token3);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('PAYMENT_BILLER_REFUSED');

    const [payment] = await rows<{ id: string; status: string }>(
      observer,
      `SELECT id, status FROM payments.payment WHERE paying_account_id = $1`,
      [thirdAgentId],
    );
    expect(payment?.status).toBe('REFUNDED');

    const [reservation] = await rows<{ status: string }>(
      observer,
      `SELECT status FROM fraud.account_limit_reservations WHERE payment_id = $1`,
      [payment!.id],
    );
    expect(reservation?.status).toBe('RELEASED');

    await expect(walletBalances(observer, w3.id)).resolves.toEqual({
      available: '1500.00',
      held: '0.00',
      total: '1500.00',
    });

    const replay = await postAgentPayment(body, key, token3);
    expect(replay.status).toBe(422);
    expect(replay.body.code).toBe('PAYMENT_BILLER_REFUSED');
  });
});
