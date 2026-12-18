import { createHmac, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Money } from '@repo/shared-kernel';
import { Test, type TestingModule } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module.js';
import {
  BILLER_OUTCOME_LOGGER,
  Payment,
  PaymentTrigger,
  type BillerOutcomeLogger,
} from '../src/modules/payments/index.js';
import { DrizzlePaymentRepository } from '../src/modules/payments/infrastructure/drizzle-payment.repository.js';
import {
  WalletHoldService,
  WalletLedgerService,
} from '../src/modules/wallets/index.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

const CALLBACK_SECRET = 'e2e-topupnet-callback-secret';

function sign(rawBody: string): string {
  return `sha256=${createHmac('sha256', CALLBACK_SECRET).update(rawBody).digest('hex')}`;
}

describe('TopUpNet inbound callback over HTTP with real PostgreSQL (e2e, hard case 6)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let observer: Pool;
  let walletLedger: WalletLedgerService;
  let holds: WalletHoldService;
  let outcomeLogger: BillerOutcomeLogger;

  let customerId: string;
  let walletId: string;
  let billerId: string;
  let serviceId: string;

  const previousEnv: Record<string, string | undefined> = {};

  const setEnv = (key: string, value: string): void => {
    if (!(key in previousEnv)) previousEnv[key] = process.env[key];
    process.env[key] = value;
  };

  const rows = async <T extends Record<string, unknown>>(
    text: string,
    values: unknown[] = [],
  ): Promise<T[]> => (await observer.query<T>(text, values)).rows;

  const postCallback = (rawBody: string) =>
    request(app.getHttpServer())
      .post('/v1/callbacks/topupnet')
      .set('Content-Type', 'application/json')
      .set('x-topupnet-signature', sign(rawBody))
      .send(rawBody);

  beforeAll(async () => {
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });

    setEnv('DATABASE_URL', testDb.connectionUri);
    setEnv('RABBITMQ_URL', '');
    setEnv('TOPUPNET_CALLBACK_SECRET', CALLBACK_SECRET);

    customerId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email)
       VALUES ($1, 'customer', 'Callback Customer', $2)`,
      [customerId, `${customerId}@example.test`],
    );

    const biller = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.billers (code, name, protocol, is_active)
       VALUES ('TOPUPNET', 'TopUpNet', 'REST_JSON', true)
       RETURNING id`,
    );
    billerId = biller.rows[0]!.id;

    const service = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.biller_services
         (biller_id, code, name, category, min_amount, max_amount, is_active)
       VALUES ($1, 'topup', 'Mobile top-up', 'MOBILE', 5.00, 1000.00, true)
       RETURNING id`,
      [billerId],
    );
    serviceId = service.rows[0]!.id;

    await testDb.pool.query(
      `INSERT INTO fees.fee_policies (biller_id, category, strategy_type, config, is_active)
       VALUES (NULL, 'MOBILE', 'FIXED', '{"fee":"1.00"}'::jsonb, true)`,
    );

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication({ rawBody: true });
    app.enableShutdownHooks();
    await app.init();
    await app.listen(0, '127.0.0.1');

    walletLedger = app.get(WalletLedgerService);
    holds = app.get(WalletHoldService);
    outcomeLogger = app.get<BillerOutcomeLogger>(BILLER_OUTCOME_LOGGER);

    const wallet = await walletLedger.createWalletForAccount(customerId);
    walletId = wallet.id;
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
      await testDb?.stop();
      for (const [key, value] of Object.entries(previousEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('applies one signed callback and ignores concurrent + sequential duplicates over HTTP', async () => {
    const payment = Payment.create(
      {
        id: randomUUID(),
        reference: `PAY-${randomUUID().toUpperCase()}`,
        customerId,
        payingAccountId: customerId,
        payingWalletId: walletId,
        billerId,
        serviceId,
        amount: new Money('25.00', 'EGP'),
        fee: new Money('1.00', 'EGP'),
        commission: new Money('0.00', 'EGP'),
        total: new Money('26.00', 'EGP'),
      },
      { now: () => new Date() },
    );
    payment.apply(PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE);
    payment.apply(PaymentTrigger.REQUEST_SENT_TO_BILLER);

    const repository = new DrizzlePaymentRepository(testDb.db, {
      now: () => new Date(),
    });
    await repository.create(payment);
    await holds.holdFunds({
      paymentId: payment.id,
      walletId,
      amount: '26.00',
      actorId: customerId,
      actorType: 'USER',
      correlationId: payment.id,
    });

    const warnSpy = vi.spyOn(outcomeLogger, 'warn');

    const topupId = `TN-${randomUUID()}`;
    const rawBody = JSON.stringify({
      event: 'topup.completed',
      topup_id: topupId,
      reference: payment.reference,
      status: 'SUCCESS',
      amount: '25.00',
      timestamp: new Date().toISOString(),
    });

    const concurrent = await Promise.all([
      postCallback(rawBody),
      postCallback(rawBody),
    ]);
    for (const response of concurrent) {
      expect(response.status).toBe(200);
    }

    const allResponses = [...concurrent];
    const sequential = await postCallback(rawBody);
    expect(sequential.status).toBe(200);
    allResponses.push(sequential);

    const applied = allResponses.filter(
      (response) => response.body.applied === true,
    );
    const duplicates = allResponses.filter(
      (response) => response.body.duplicate === true,
    );
    expect(applied).toHaveLength(1);
    expect(duplicates).toHaveLength(2);
    expect(applied[0]!.body).toEqual({
      applied: true,
      duplicate: false,
      reason: 'COMPLETED',
    });
    for (const response of duplicates) {
      expect(response.body).toEqual({
        applied: false,
        duplicate: true,
        reason: 'DUPLICATE',
      });
    }

    const paymentRows = await rows<{ status: string; version: string }>(
      `SELECT status, version FROM payments.payment WHERE id = $1`,
      [payment.id],
    );
    expect(paymentRows).toEqual([{ status: 'COMPLETED', version: '3' }]);

    const holdsRows = await rows<{ status: string }>(
      `SELECT status FROM wallet.holds WHERE payment_id = $1`,
      [payment.id],
    );
    expect(holdsRows).toEqual([{ status: 'CAPTURED' }]);

    expect(
      await rows(
        `SELECT id FROM wallet.ledger_transactions WHERE reference = $1`,
        [`capture:${payment.id}`],
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        `SELECT id FROM messaging.outbox_messages WHERE message_id = $1`,
        [`payment-completed:${payment.id}`],
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        `SELECT id FROM audit.audit_log
         WHERE entity_id = $1 AND action = 'payment.outcome.applied'`,
        [payment.id],
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        `SELECT id FROM payments.biller_callback_events
         WHERE biller_code = 'TOPUPNET' AND external_reference = $1 AND status = 'COMPLETED'`,
        [topupId],
      ),
    ).toHaveLength(1);

    // The duplicate callback is recorded through the established outcome
    // logger as an ignored duplicate, not silently dropped.
    const duplicateLogs = warnSpy.mock.calls.filter(
      ([message, context]) =>
        message === 'payment.outcome.ignored' &&
        context.reason === 'DUPLICATE' &&
        context.paymentId === payment.id,
    );
    expect(duplicateLogs).toHaveLength(2);
    warnSpy.mockRestore();

    await expect(
      walletLedger.getWalletBalances(customerId),
    ).resolves.toMatchObject({
      available: '974.00',
      held: '0.00',
      total: '974.00',
    });
  });
});
