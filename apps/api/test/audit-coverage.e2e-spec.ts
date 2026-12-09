import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import { Money, SystemClock } from '@repo/shared-kernel';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { Role } from '../src/common/auth/roles.enum.js';
import {
  DATABASE_CONNECTION,
  type Database,
  type DatabaseExecutor,
} from '../src/database/index.js';
import {
  AUDIT_PORT,
  AUDIT_TRANSACTION_FACTORY,
  type AuditEvent,
  type AuditPort,
  type AuditRecordOptions,
  type AuditTransactionFactory,
} from '../src/modules/audit/index.js';
import { DrizzleAudit } from '../src/modules/audit/infrastructure/drizzle-audit.adapter.js';
import { BillerOutcomeHandler } from '../src/modules/payments/application/biller-outcome.handler.js';
import { PaymentTrigger } from '../src/modules/payments/domain/payment-trigger.js';
import { Payment } from '../src/modules/payments/domain/payment.js';
import { DrizzlePaymentRepository } from '../src/modules/payments/infrastructure/drizzle-payment.repository.js';
import {
  WalletHoldService,
  WalletLedgerService,
} from '../src/modules/wallets/index.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

interface AuditRow {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  actor_id: string | null;
  actor_type: string;
  reason: string | null;
  details: Record<string, unknown>;
  correlation_id: string | null;
}

/**
 * General-purpose audit coverage matrix against real PostgreSQL:
 *
 * - Registration & wallet provisioning (atomic + correlated)
 * - Account lifecycle changes (admin verification with reason)
 * - Authentication & security failures (independent logging policy via AUDIT_PORT)
 * - Administrative catalog actions (shared audit.audit_log, no separate table)
 * - Financial money movements (ledger tx, hold, capture, release, biller outcome)
 * - Audit failure rollback across all transactional categories
 * - Envelope & sensitive-data validation
 * - Append-only enforcement across every category
 */
describe('General-purpose audit coverage matrix (e2e)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let previousDatabaseUrl: string | undefined;
  let adminToken: string;
  let auditPort: AuditPort;
  let ledger: WalletLedgerService;
  let holds: WalletHoldService;
  let outcomeHandler: BillerOutcomeHandler;
  let paymentRepo: DrizzlePaymentRepository;

  let failAction: string | null = null;
  let sequence = 0;

  const controllableAuditFactory: AuditTransactionFactory = {
    forTransaction(transaction: unknown): AuditPort {
      const real = new DrizzleAudit(transaction as DatabaseExecutor);
      return {
        async record(
          event: AuditEvent,
          options?: AuditRecordOptions,
        ): Promise<void> {
          if (failAction !== null && event.action === failAction) {
            throw new Error(`forced audit failure for ${event.action}`);
          }
          await real.record(event, options);
        },
      };
    },
  };

  const nextId = (): number => {
    sequence += 1;
    return sequence;
  };

  async function queryAuditRows(
    whereClause: string,
    params: unknown[] = [],
  ): Promise<AuditRow[]> {
    const result = await testDb.pool.query<AuditRow>(
      `SELECT id, action, entity_type, entity_id, actor_id, actor_type, reason, details, correlation_id FROM audit.audit_log WHERE ${whereClause} ORDER BY created_at ASC, id ASC`,
      params,
    );
    return result.rows;
  }

  async function registerCustomer(label: string) {
    const id = nextId();
    const res = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({
        name: `User ${label}`,
        email: `audit.${label}.${id}@example.test`,
        phone: `+2011${String(id).padStart(8, '0')}`,
        identifier: `audit.${label}.${id}`,
        password: 'correct horse battery',
      })
      .expect(201);

    const walletRes = await testDb.pool.query<{ id: string }>(
      'SELECT id FROM wallet.wallets WHERE account_id = $1',
      [res.body.user.id],
    );

    return {
      accountId: res.body.user.id as string,
      walletId: walletRes.rows[0]!.id,
      identifier: `audit.${label}.${id}`,
      password: 'correct horse battery',
      accessToken: res.body.accessToken as string,
    };
  }

  beforeAll(async () => {
    previousDatabaseUrl = process.env.DATABASE_URL;
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });
    process.env.DATABASE_URL = testDb.connectionUri;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AUDIT_TRANSACTION_FACTORY)
      .useValue(controllableAuditFactory)
      .compile();

    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
    await app.init();

    const tokens = app.get(TokenService);
    adminToken = (
      await tokens.issue('audit-admin-1', { claims: { role: Role.Admin } })
    ).accessToken;

    auditPort = app.get<AuditPort>(AUDIT_PORT);
    ledger = app.get(WalletLedgerService);
    holds = app.get(WalletHoldService);
    outcomeHandler = app.get(BillerOutcomeHandler);
    paymentRepo = new DrizzlePaymentRepository(
      app.get<Database>(DATABASE_CONNECTION),
      new SystemClock(),
    );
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

  it('uses one shared audit.audit_log table without legacy catalog.audit_events', async () => {
    const legacy = await testDb.pool.query<{ exists: boolean }>(
      `SELECT to_regclass('catalog.audit_events') IS NOT NULL AS exists`,
    );
    expect(legacy.rows[0]!.exists).toBe(false);
  });

  it('audits registration + wallet creation atomically and rolls back both on audit failure', async () => {
    const customer = await registerCustomer('reg');

    const rows = await queryAuditRows('correlation_id = $1', [
      customer.accountId,
    ]);
    expect(rows.map((row) => row.action)).toEqual([
      'wallet.created',
      'account.customer.registered',
    ]);
    expect(rows[0]).toMatchObject({
      action: 'wallet.created',
      entity_type: 'wallet',
      entity_id: customer.walletId,
      actor_id: customer.accountId,
      actor_type: 'USER',
      correlation_id: customer.accountId,
    });
    expect(rows[1]).toMatchObject({
      action: 'account.customer.registered',
      entity_type: 'account',
      entity_id: customer.accountId,
      actor_id: customer.accountId,
      actor_type: 'USER',
      correlation_id: customer.accountId,
    });

    const failingId = nextId();
    failAction = 'account.customer.registered';
    try {
      await request(app.getHttpServer())
        .post('/v1/auth/register')
        .send({
          name: 'Rolled Back',
          email: `rollback.${failingId}@example.test`,
          phone: `+2012${String(failingId).padStart(8, '0')}`,
          identifier: `rollback.${failingId}`,
          password: 'correct horse battery',
        })
        .expect(500);
    } finally {
      failAction = null;
    }

    const accounts = await testDb.pool.query(
      'SELECT id FROM accounts.account WHERE identifier = $1',
      [`rollback.${failingId}`],
    );
    expect(accounts.rows).toHaveLength(0);
    const audits = await queryAuditRows(
      "action = 'wallet.created' AND details->>'accountId' NOT IN (SELECT id FROM accounts.account)",
    );
    expect(audits).toHaveLength(0);
  });

  it('audits account lifecycle verification changes with admin actorType and reason, and rolls back on audit failure', async () => {
    const customer = await registerCustomer('verify');

    await request(app.getHttpServer())
      .post(`/v1/admin/users/${customer.accountId}/verification`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ level: 'verified', reason: 'National ID verified' })
      .expect(200);

    const rows = await queryAuditRows(
      "action = 'account.verification.changed' AND entity_id = $1",
      [customer.accountId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'account.verification.changed',
      entity_type: 'account',
      entity_id: customer.accountId,
      actor_id: 'audit-admin-1',
      actor_type: 'ADMIN',
      reason: 'National ID verified',
      details: { before: 'basic', after: 'verified' },
    });

    failAction = 'account.verification.changed';
    try {
      await request(app.getHttpServer())
        .post(`/v1/admin/users/${customer.accountId}/verification`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ level: 'basic', reason: 'Should roll back' })
        .expect(500);
    } finally {
      failAction = null;
    }

    const accountRow = await testDb.pool.query<{ verification_level: string }>(
      'SELECT verification_level FROM accounts.account WHERE id = $1',
      [customer.accountId],
    );
    expect(accountRow.rows[0]!.verification_level).toBe('verified');
  });

  it('logs failed authentication security events independently without rolling back on 401/403', async () => {
    const customer = await registerCustomer('sec');

    await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ identifier: customer.identifier, password: 'wrong-password' })
      .expect(401);

    await testDb.pool.query(
      "UPDATE accounts.account SET status = 'blocked' WHERE id = $1",
      [customer.accountId],
    );

    await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ identifier: customer.identifier, password: customer.password })
      .expect(403);

    const securityRows = await queryAuditRows(
      "action = 'account.login.failed' AND entity_id = $1",
      [customer.accountId],
    );
    expect(securityRows).toHaveLength(2);
    expect(securityRows[0]).toMatchObject({
      actor_id: null,
      actor_type: 'SYSTEM',
      reason: 'INVALID_CREDENTIALS',
      details: {
        outcome: 'REJECTED',
        errorCode: 'INVALID_CREDENTIALS',
        accountFound: true,
      },
    });
    expect(securityRows[1]).toMatchObject({
      actor_id: null,
      actor_type: 'SYSTEM',
      reason: 'ACCOUNT_BLOCKED',
      details: {
        outcome: 'REJECTED',
        errorCode: 'ACCOUNT_BLOCKED',
        accountStatus: 'blocked',
      },
    });
  });

  it('audits admin biller catalog changes in audit.audit_log and rolls back on audit failure', async () => {
    const createdRes = await request(app.getHttpServer())
      .post('/v1/admin/billers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'AUDITBILLER',
        name: 'Audit Biller',
        protocol: 'REST_JSON',
        reason: 'Onboard new utility biller',
      })
      .expect(201);

    const billerId = createdRes.body.id as string;

    await request(app.getHttpServer())
      .post(`/v1/admin/billers/${billerId}/disable`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const rows = await queryAuditRows('entity_id = $1', [billerId]);
    expect(rows.map((row) => row.action)).toEqual([
      'catalog.biller.created',
      'catalog.biller.disabled',
    ]);
    expect(rows[0]).toMatchObject({
      actor_id: 'audit-admin-1',
      actor_type: 'ADMIN',
      reason: 'Onboard new utility biller',
    });

    failAction = 'catalog.biller.updated';
    try {
      await request(app.getHttpServer())
        .patch(`/v1/admin/billers/${billerId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Must Roll Back' })
        .expect(500);
    } finally {
      failAction = null;
    }

    const billerRow = await testDb.pool.query<{ name: string }>(
      'SELECT name FROM catalog.billers WHERE id = $1',
      [billerId],
    );
    expect(billerRow.rows[0]!.name).toBe('Audit Biller');
  });

  it('audits every money movement atomically (ledger tx, hold, capture, release, payment outcome) and rolls back on failure', async () => {
    const payer = await registerCustomer('payer');
    const funding = await registerCustomer('funding');

    // 1. Ledger transaction
    const tx = await ledger.createLedgerTransaction({
      reference: `fund:${randomUUID()}`,
      description: 'Initial wallet funding',
      actorId: payer.accountId,
      actorType: 'USER',
      reason: 'Seed balance',
      entries: [
        { walletId: payer.walletId, amount: '500.00' },
        { walletId: funding.walletId, amount: '-500.00' },
      ],
    });

    const ledgerAudit = await queryAuditRows(
      "action = 'wallet.ledger_transaction.created' AND entity_id = $1",
      [tx.id],
    );
    expect(ledgerAudit).toHaveLength(1);
    expect(ledgerAudit[0]).toMatchObject({
      actor_id: payer.accountId,
      actor_type: 'USER',
      reason: 'Seed balance',
    });

    // 2. Hold + Capture via BillerOutcomeHandler
    const payment1 = Payment.create(
      {
        id: randomUUID(),
        reference: `PAY-CAP-${randomUUID()}`,
        customerId: payer.accountId,
        billerId: 'biller-audit-1',
        amount: new Money('90.00', 'EGP'),
        fee: new Money('10.00', 'EGP'),
        commission: new Money('0.00', 'EGP'),
        total: new Money('100.00', 'EGP'),
      },
      new SystemClock(),
    );
    payment1.apply(PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE);
    payment1.apply(PaymentTrigger.REQUEST_SENT_TO_BILLER);
    await paymentRepo.create(payment1);

    const hold1 = await holds.holdFunds({
      paymentId: payment1.id,
      walletId: payer.walletId,
      amount: '100.00',
      actorId: payer.accountId,
    });

    await outcomeHandler.applyBillerOutcome({
      paymentId: payment1.id,
      reference: payment1.reference,
      status: 'COMPLETED',
      actorId: payer.accountId,
      source: 'SYNC',
    });

    const p1Audits = await queryAuditRows('correlation_id = $1', [payment1.id]);
    expect(p1Audits.map((row) => row.action)).toEqual([
      'wallet.hold.succeeded',
      'wallet.hold.captured',
      'payment.outcome.applied',
    ]);
    expect(p1Audits[0]!.entity_id).toBe(hold1.id);
    expect(p1Audits[1]!.entity_id).toBe(hold1.id);
    expect(p1Audits[2]!.entity_id).toBe(payment1.id);

    // 3. Hold + Release via BillerOutcomeHandler
    const payment2 = Payment.create(
      {
        id: randomUUID(),
        reference: `PAY-REL-${randomUUID()}`,
        customerId: payer.accountId,
        billerId: 'biller-audit-2',
        amount: new Money('45.00', 'EGP'),
        fee: new Money('5.00', 'EGP'),
        commission: new Money('0.00', 'EGP'),
        total: new Money('50.00', 'EGP'),
      },
      new SystemClock(),
    );
    payment2.apply(PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE);
    payment2.apply(PaymentTrigger.REQUEST_SENT_TO_BILLER);
    await paymentRepo.create(payment2);

    await holds.holdFunds({
      paymentId: payment2.id,
      walletId: payer.walletId,
      amount: '50.00',
      actorId: payer.accountId,
    });

    await outcomeHandler.applyBillerOutcome({
      paymentId: payment2.id,
      reference: payment2.reference,
      status: 'FAILED',
      reason: 'Biller rejected meter',
      source: 'CALLBACK',
    });

    const p2Audits = await queryAuditRows('correlation_id = $1', [payment2.id]);
    expect(p2Audits.map((row) => row.action)).toEqual([
      'wallet.hold.succeeded',
      'wallet.hold.released',
      'payment.outcome.applied',
    ]);
    expect(p2Audits[1]).toMatchObject({
      actor_type: 'SYSTEM',
      reason: 'Biller rejected meter',
    });
    expect(p2Audits[2]).toMatchObject({
      actor_id: null,
      actor_type: 'SYSTEM',
      reason: 'Biller rejected meter',
    });

    // 4. Rollback on audit failure during hold
    const failedPaymentId = randomUUID();
    failAction = 'wallet.hold.succeeded';
    try {
      await expect(
        holds.holdFunds({
          paymentId: failedPaymentId,
          walletId: payer.walletId,
          amount: '25.00',
          actorId: payer.accountId,
        }),
      ).rejects.toThrow('forced audit failure');
    } finally {
      failAction = null;
    }

    await expect(holds.getWalletBalances(payer.walletId)).resolves.toEqual({
      available: '400.00',
      held: '0.00',
      total: '400.00',
    });
  });

  it('rejects sensitive data and missing mandatory reasons at the audit boundary', async () => {
    await expect(
      auditPort.record({
        action: 'account.password.changed',
        entityType: 'account',
        entityId: 'acc-x',
        actorId: 'acc-x',
        actorType: 'USER',
        details: { passwordHash: '$scrypt$secret' },
      }),
    ).rejects.toMatchObject({ code: 'AUDIT_SENSITIVE_DATA_FORBIDDEN' });

    await expect(
      auditPort.record(
        {
          action: 'admin.limit.changed',
          entityType: 'settings',
          entityId: 'basic',
          actorId: 'audit-admin-1',
          actorType: 'ADMIN',
        },
        { requireReason: true },
      ),
    ).rejects.toMatchObject({ code: 'AUDIT_REASON_REQUIRED' });
  });

  it('enforces append-only protection across all audit event categories', async () => {
    const sampleRows = await testDb.pool.query<{ id: string; action: string }>(
      `SELECT DISTINCT ON (actor_type) id, action FROM audit.audit_log ORDER BY actor_type, created_at`,
    );
    expect(sampleRows.rows.length).toBeGreaterThanOrEqual(3);

    for (const row of sampleRows.rows) {
      await expect(
        testDb.pool.query('UPDATE audit.audit_log SET reason = $1 WHERE id = $2', [
          'tampered',
          row.id,
        ]),
      ).rejects.toMatchObject({ code: '55000' });

      await expect(
        testDb.pool.query('DELETE FROM audit.audit_log WHERE id = $1', [row.id]),
      ).rejects.toMatchObject({ code: '55000' });
    }
  });
});
