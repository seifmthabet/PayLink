import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { Role } from '../src/common/auth/roles.enum.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

/**
 * Payment lookup against a real PostgreSQL with the real migrations.
 *
 * The fixtures are inserted with SQL on purpose: payment creation is a later
 * issue, so these tests must not depend on the write workflow they are not
 * testing. Ledger rows are inserted inside one transaction because the
 * zero-sum check is a deferred constraint trigger.
 */
describe('Payment lookup (e2e)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let previousDatabaseUrl: string | undefined;

  const customerAccountId = `customer-${randomUUID()}`;
  const otherCustomerAccountId = `customer-${randomUUID()}`;
  const agentAccountId = `agent-${randomUUID()}`;
  const otherAgentAccountId = `agent-${randomUUID()}`;

  const paymentId = randomUUID();
  const otherPaymentId = randomUUID();
  const customerWalletId = randomUUID();
  const agentWalletId = randomUUID();
  const platformWalletId = randomUUID();
  const billerWalletId = randomUUID();
  const otherCustomerWalletId = randomUUID();
  const inactiveBillerId = randomUUID();
  const unknownBillerId = randomUUID();

  const reference = `PL-A-${randomUUID()}`;
  const otherReference = `PL-B-${randomUUID()}`;
  const failedPaymentId = randomUUID();
  const rejectedPaymentId = randomUUID();
  const failedReference = `PL-LIST-FAILED-${randomUUID()}`;
  const rejectedReference = `PL-LIST-REJECTED-${randomUUID()}`;

  let customerToken: string;
  let otherCustomerToken: string;
  let agentToken: string;
  let otherAgentToken: string;
  let supportToken: string;

  const get = (url: string, token?: string) => {
    const call = request(app.getHttpServer()).get(url);
    return token === undefined ? call : call.set('Authorization', `Bearer ${token}`);
  };

  const sql = async (statement: string): Promise<void> => {
    await testDb.pool.query(statement);
  };

  beforeAll(async () => {
    previousDatabaseUrl = process.env.DATABASE_URL;
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });
    process.env.DATABASE_URL = testDb.connectionUri;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
    await app.init();

    const tokens = app.get(TokenService);
    const issue = async (id: string, role: Role): Promise<string> =>
      (await tokens.issue(id, { claims: { role } })).accessToken;

    customerToken = await issue(customerAccountId, Role.Customer);
    otherCustomerToken = await issue(otherCustomerAccountId, Role.Customer);
    agentToken = await issue(agentAccountId, Role.Agent);
    otherAgentToken = await issue(otherAgentAccountId, Role.Agent);
    supportToken = await issue(`support-${randomUUID()}`, Role.Support);

    await sql(`
      BEGIN;
      INSERT INTO accounts.account (id, role) VALUES
        ('${customerAccountId}', 'customer'),
        ('${otherCustomerAccountId}', 'customer'),
        ('${agentAccountId}', 'agent'),
        ('${otherAgentAccountId}', 'agent');

      INSERT INTO catalog.billers (id, code, name, protocol, is_active)
      VALUES ('${inactiveBillerId}', 'RETIREDCO', 'Retired Co', 'REST_JSON', false);

      INSERT INTO wallet.wallets (id, account_id, system_key, wallet_type, currency) VALUES
        ('${customerWalletId}', '${customerAccountId}', NULL, 'CUSTOMER', 'EGP'),
        ('${otherCustomerWalletId}', '${otherCustomerAccountId}', NULL, 'CUSTOMER', 'EGP'),
        ('${agentWalletId}', '${agentAccountId}', NULL, 'AGENT', 'EGP'),
        ('${platformWalletId}', NULL, 'platform:fee', 'PLATFORM_FEE', 'EGP'),
        ('${billerWalletId}', NULL, 'biller:${inactiveBillerId}', 'BILLER_CLEARING', 'EGP');

      INSERT INTO payments.payment (
        id, reference, customer_id, paying_account_id, biller_id, agent_id,
        agent_wallet_id, bill_account_ref, biller_reference, amount, fee,
        commission, total, status, failure_reason, version, created_at,
        updated_at
      ) VALUES (
        '${paymentId}', '${reference}', '${customerAccountId}',
        '${customerAccountId}', '${inactiveBillerId}',
        '${agentAccountId}', '${agentWalletId}', '01123456789', 'ELC-1',
        100.00, 2.50, 1.00, 102.50, 'COMPLETED', NULL, 3,
        '2026-12-07T09:00:00Z', '2026-12-07T09:10:00Z'
      ), (
        '${failedPaymentId}', '${failedReference}', '${customerAccountId}',
        '${customerAccountId}', '${inactiveBillerId}', '${agentAccountId}',
        '${agentWalletId}', '01123456789', NULL, 40.00, 0.00, 0.00, 40.00,
        'FAILED', 'The biller rejected this payment.', 5,
        '2026-12-07T11:00:00Z', '2026-12-07T11:05:00Z'
      ), (
        '${rejectedPaymentId}', '${rejectedReference}', '${customerAccountId}',
        '${customerAccountId}', '${inactiveBillerId}', '${agentAccountId}',
        '${agentWalletId}', '01123456789', NULL, 30.00, 0.00, 0.00, 30.00,
        'REJECTED', 'Insufficient funds.', 1,
        '2026-12-07T10:00:00Z', '2026-12-07T10:00:00Z'
      ), (
        '${otherPaymentId}', '${otherReference}', '${otherCustomerAccountId}',
        '${otherCustomerAccountId}', '${unknownBillerId}', NULL, NULL, NULL,
        NULL, 50.00, 0.00, 0.00, 50.00, 'INITIATED', NULL, 0,
        '2026-12-07T09:20:00Z', '2026-12-07T09:20:00Z'
      );

      INSERT INTO payments.payment_history (
        payment_id, payment_version, from_status, to_status, trigger_event,
        note, actor_id, metadata, occurred_at
      ) VALUES
        ('${paymentId}', 1, 'INITIATED', 'FUNDS_HELD',
         'FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE', NULL,
         '${customerAccountId}', '{"source":"SYNC"}', '2026-12-07T09:01:00Z'),
        ('${paymentId}', 2, 'FUNDS_HELD', 'SENT_TO_BILLER',
         'REQUEST_SENT_TO_BILLER', NULL, 'system:biller-outcome', '{}',
         '2026-12-07T09:02:00Z'),
        ('${paymentId}', 3, 'SENT_TO_BILLER', 'COMPLETED',
         'BILLER_CONFIRMED', NULL, 'biller-sync',
         '{"source":"SYNC","billerReference":"ELC-1"}', '2026-12-07T09:10:00Z');

      INSERT INTO wallet.ledger_transactions (id, reference, description, created_at) VALUES
        ('${randomUUID()}', 'hold:${paymentId}', 'Hold funds for payment', '2026-12-07T09:01:00Z'),
        ('${randomUUID()}', 'capture:${paymentId}', 'Capture payment', '2026-12-07T09:10:00Z');

      INSERT INTO wallet.ledger_entries (
        ledger_transaction_id, wallet_id, amount, bucket, entry_type,
        payment_id, created_at
      )
      SELECT id, '${customerWalletId}', -102.50, 'AVAILABLE', 'HOLD', '${paymentId}',
             '2026-12-07T09:01:00Z'
      FROM wallet.ledger_transactions WHERE reference = 'hold:${paymentId}';
      INSERT INTO wallet.ledger_entries (
        ledger_transaction_id, wallet_id, amount, bucket, entry_type,
        payment_id, created_at
      )
      SELECT id, '${customerWalletId}', 102.50, 'HELD', 'HOLD', '${paymentId}',
             '2026-12-07T09:01:00Z'
      FROM wallet.ledger_transactions WHERE reference = 'hold:${paymentId}';

      INSERT INTO wallet.ledger_entries (
        ledger_transaction_id, wallet_id, amount, bucket, entry_type,
        payment_id, created_at
      )
      SELECT tx.id, capture.wallet_id, capture.amount, capture.bucket,
             capture.entry_type, '${paymentId}', '2026-12-07T09:10:00Z'
      FROM wallet.ledger_transactions AS tx
      CROSS JOIN (VALUES
        ('${customerWalletId}'::uuid, -102.50::numeric, 'HELD', 'CHARGE'),
        ('${billerWalletId}'::uuid, 100.00::numeric, 'AVAILABLE', 'CHARGE'),
        ('${platformWalletId}'::uuid, 1.50::numeric, 'AVAILABLE', 'FEE_INCOME'),
        ('${agentWalletId}'::uuid, 1.00::numeric, 'AVAILABLE', 'COMMISSION')
      ) AS capture(wallet_id, amount, bucket, entry_type)
      WHERE tx.reference = 'capture:${paymentId}';

      INSERT INTO messaging.outbox_messages (
        message_id, type, version, occurred_at, payload, published_at,
        available_at, attempts, last_error, created_at
      ) VALUES
        ('payment-completed:${paymentId}', 'payment.completed', 1,
         '2026-12-07T09:10:00Z',
         jsonb_build_object('paymentId', '${paymentId}', 'reference', '${reference}'),
         '2026-12-07T09:10:01Z', '2026-12-07T09:10:00Z', 1, NULL,
         '2026-12-07T09:10:00Z'),
        ('payment-failed:${paymentId}', 'payment.failed', 1,
         '2026-12-07T09:11:00Z',
         jsonb_build_object('paymentId', '${paymentId}', 'reference', '${reference}'),
         NULL, now() + interval '1 day', 3, 'broker offline',
         '2026-12-07T09:11:00Z'),
        ('payment-completed:${otherPaymentId}', 'payment.completed', 1,
         '2026-12-07T09:21:00Z',
         jsonb_build_object('paymentId', '${otherPaymentId}', 'reference', '${otherReference}'),
         NULL, now() + interval '1 day', 0, NULL,
         '2026-12-07T09:21:00Z');
      COMMIT;
    `);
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
      await testDb?.stop();
    }
  });

  describe('authorization', () => {
    it('rejects anonymous callers with 401', async () => {
      await get(`/v1/payments/${reference}`).expect(401);
      await get(`/v1/support/payments/${reference}`).expect(401);
    });

    it('rejects support on the owner route and customers on the support route', async () => {
      await get(`/v1/payments/${reference}`, supportToken).expect(403);
      await get(`/v1/support/payments/${reference}`, customerToken).expect(403);
      await get(`/v1/support/payments/${reference}`, agentToken).expect(403);
    });

    it('rejects a malformed reference with 422', async () => {
      await get(`/v1/payments/${'R'.repeat(101)}`, customerToken).expect(422);
      await get(`/v1/payments/${encodeURIComponent('   ')}`, customerToken).expect(
        422,
      );
    });
  });

  describe('customer lookup', () => {
    it('returns the owned payment with history and no internal ledger or outbox data', async () => {
      const res = await get(`/v1/payments/${reference}`, customerToken).expect(
        200,
      );

      expect(res.body).toMatchObject({
        id: paymentId,
        reference,
        status: 'COMPLETED',
        initiatedBy: 'agent',
        amount: '100.00',
        fee: '2.50',
        total: '102.50',
        currency: 'EGP',
        billerReference: 'ELC-1',
        billAccountRef: '01123456789',
        biller: {
          id: inactiveBillerId,
          code: 'RETIREDCO',
          name: 'Retired Co',
          isActive: false,
        },
        service: null,
        notifications: [],
      });

      // Owner-facing fields and internal ledger/outbox data never appear.
      expect(res.body).not.toHaveProperty('customerId');
      expect(res.body).not.toHaveProperty('commission');
      expect(res.body).not.toHaveProperty('agentWalletId');
      expect(res.body).not.toHaveProperty('ledgerEntries');
      expect(res.body).not.toHaveProperty('eventPublications');

      // History starts at the synthetic INITIATED origin.
      expect(res.body.history).toHaveLength(4);
      expect(res.body.history[0]).toMatchObject({
        fromStatus: null,
        toStatus: 'INITIATED',
        event: 'PAYMENT_CREATED',
        persisted: false,
      });
      expect(res.body.history[3]).toMatchObject({
        toStatus: 'COMPLETED',
        actorId: 'biller-sync',
        metadata: { source: 'SYNC', billerReference: 'ELC-1' },
        persisted: true,
      });
    });

    it('hides another customer payment and an unknown reference identically', async () => {
      const other = await get(
        `/v1/payments/${otherReference}`,
        customerToken,
      ).expect(404);
      const unknown = await get(
        `/v1/payments/PL-DOES-NOT-EXIST`,
        customerToken,
      ).expect(404);

      expect(other.body).toMatchObject({
        statusCode: 404,
        code: 'PAYMENT_NOT_FOUND',
        message: 'Payment not found.',
      });
      expect(unknown.body).toMatchObject({
        statusCode: 404,
        code: 'PAYMENT_NOT_FOUND',
        message: 'Payment not found.',
      });
    });

    it('returns a payment without history or ledger as its own origin', async () => {
      const res = await get(
        `/v1/payments/${otherReference}`,
        otherCustomerToken,
      ).expect(200);

      expect(res.body).toMatchObject({
        reference: otherReference,
        status: 'INITIATED',
        initiatedBy: 'customer',
        currency: null,
        biller: null,
        notifications: [],
      });
      expect(res.body).not.toHaveProperty('ledgerEntries');
      expect(res.body).not.toHaveProperty('eventPublications');
      expect(res.body.history).toHaveLength(1);
      expect(res.body.history[0]).toMatchObject({
        event: 'PAYMENT_CREATED',
        toStatus: 'INITIATED',
        persisted: false,
      });
    });
  });

  describe('agent lookup', () => {
    it('returns the payment the agent initiated with commission but no internal ledger data', async () => {
      const res = await get(`/v1/payments/${reference}`, agentToken).expect(
        200,
      );

      expect(res.body).toMatchObject({
        reference,
        status: 'COMPLETED',
        initiatedBy: 'agent',
        commission: '1.00',
        agentId: agentAccountId,
      });
      expect(res.body).not.toHaveProperty('customerId');
      expect(res.body).not.toHaveProperty('agentWalletId');
      expect(res.body).not.toHaveProperty('ledgerEntries');
      expect(res.body).not.toHaveProperty('eventPublications');
    });

    it('hides a payment initiated by another agent', async () => {
      await get(`/v1/payments/${reference}`, otherAgentToken).expect(404);
    });
  });

  describe('list payments', () => {
    it('rejects anonymous callers with 401 and support with 403', async () => {
      await get('/v1/payments').expect(401);
      await get('/v1/payments', supportToken).expect(403);
    });

    it('scopes customer and agent lists to owned payments newest first without internal fields', async () => {
      const customerList = await get('/v1/payments', customerToken).expect(200);
      expect(customerList.body.pagination).toEqual({
        page: 1,
        limit: 20,
        totalItems: 3,
        totalPages: 1,
      });
      expect(
        (customerList.body.data as Array<{ reference: string }>).map(
          (item) => item.reference,
        ),
      ).toEqual([failedReference, rejectedReference, reference]);
      expect(customerList.body.data[0]).toMatchObject({
        reference: failedReference,
        status: 'FAILED',
        initiatedBy: 'agent',
        billerCode: 'RETIREDCO',
        serviceCode: null,
        amount: '40.00',
        fee: '0.00',
        total: '40.00',
        currency: null,
        failureReason: 'The biller rejected this payment.',
      });
      for (const item of customerList.body.data as Record<string, unknown>[]) {
        expect(item).not.toHaveProperty('customerId');
        expect(item).not.toHaveProperty('commission');
        expect(item).not.toHaveProperty('agentWalletId');
        expect(item).not.toHaveProperty('ledgerEntries');
        expect(item).not.toHaveProperty('eventPublications');
        expect(item).not.toHaveProperty('billAccountRef');
      }

      const agentList = await get('/v1/payments', agentToken).expect(200);
      expect(
        (agentList.body.data as Array<{ reference: string }>).map(
          (item) => item.reference,
        ),
      ).toEqual([failedReference, rejectedReference, reference]);
      expect(agentList.body.data[2]).toMatchObject({
        reference,
        status: 'COMPLETED',
        commission: '1.00',
        currency: 'EGP',
      });
      expect(agentList.body.data[2]).not.toHaveProperty('customerId');
      expect(agentList.body.data[2]).not.toHaveProperty('ledgerEntries');

      const otherCustomerList = await get(
        '/v1/payments',
        otherCustomerToken,
      ).expect(200);
      expect(otherCustomerList.body.data).toHaveLength(1);
      expect(otherCustomerList.body.data[0]).toMatchObject({
        reference: otherReference,
        status: 'INITIATED',
        initiatedBy: 'customer',
        billerCode: null,
        currency: null,
      });

      const otherAgentList = await get(
        '/v1/payments',
        otherAgentToken,
      ).expect(200);
      expect(otherAgentList.body.data).toEqual([]);
      expect(otherAgentList.body.pagination).toEqual({
        page: 1,
        limit: 20,
        totalItems: 0,
        totalPages: 0,
      });
    });

    it('filters by status and paginates deterministically', async () => {
      const firstPage = await get(
        '/v1/payments?page=1&limit=2',
        customerToken,
      ).expect(200);
      expect(
        (firstPage.body.data as Array<{ reference: string }>).map(
          (item) => item.reference,
        ),
      ).toEqual([failedReference, rejectedReference]);
      expect(firstPage.body.pagination).toEqual({
        page: 1,
        limit: 2,
        totalItems: 3,
        totalPages: 2,
      });

      const secondPage = await get(
        '/v1/payments?page=2&limit=2',
        customerToken,
      ).expect(200);
      expect(secondPage.body.data).toHaveLength(1);
      expect(secondPage.body.data[0].reference).toBe(reference);
      expect(secondPage.body.pagination).toEqual({
        page: 2,
        limit: 2,
        totalItems: 3,
        totalPages: 2,
      });

      const beyond = await get(
        '/v1/payments?page=3&limit=2',
        customerToken,
      ).expect(200);
      expect(beyond.body.data).toEqual([]);
      expect(beyond.body.pagination.totalItems).toBe(3);

      const failedOnly = await get(
        '/v1/payments?status=FAILED',
        customerToken,
      ).expect(200);
      expect(failedOnly.body.data).toHaveLength(1);
      expect(failedOnly.body.data[0].reference).toBe(failedReference);

      const completedOnly = await get(
        '/v1/payments?status=COMPLETED',
        agentToken,
      ).expect(200);
      expect(completedOnly.body.data).toHaveLength(1);
      expect(completedOnly.body.data[0].reference).toBe(reference);
    });

    it('rejects invalid list query parameters with 422', async () => {
      for (const query of [
        'page=0',
        'limit=0',
        'limit=101',
        'page=abc',
        'status=BOGUS',
      ]) {
        await get(`/v1/payments?${query}`, customerToken).expect(422);
      }
    });
  });

  describe('support lookup', () => {
    it('returns the full record for any payment', async () => {
      const res = await get(
        `/v1/support/payments/${reference}`,
        supportToken,
      ).expect(200);

      expect(res.body).toMatchObject({
        customerId: customerAccountId,
        agentId: agentAccountId,
        agentWalletId,
        commission: '1.00',
        currency: 'EGP',
        notifications: [],
      });
      expect(res.body.ledgerEntries).toHaveLength(6);
      expect(
        (res.body.ledgerEntries as Array<{ systemKey: string | null }>).some(
          (entry) => entry.systemKey !== null,
        ),
      ).toBe(true);

      const publications = Object.fromEntries(
        (res.body.eventPublications as Array<{
          eventType: string;
          lastPublishError: string | null;
        }>).map((event) => [event.eventType, event]),
      );
      expect(publications['payment.failed']).toMatchObject({
        status: 'pending',
        lastPublishError: 'broker offline',
      });
    });

    it('reports an unknown reference as not found', async () => {
      await get(
        `/v1/support/payments/PL-DOES-NOT-EXIST`,
        supportToken,
      ).expect(404);
    });
  });
});
