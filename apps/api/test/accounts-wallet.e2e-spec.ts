import { randomInt, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher, TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AccountsWalletService } from '../src/modules/accounts-wallet/application/accounts-wallet.service.js';
import {
  accountAuditEvents,
  paymentLimitTransactions,
  users,
  wallets,
} from '../src/modules/accounts-wallet/infrastructure/wallet-ledger.schema.js';
import { AppModule } from '../src/app.module.js';
import { Role } from '../src/common/auth/roles.enum.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

function postgresErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  const seen = new Set<object>();
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const candidate = current as { code?: unknown; cause?: unknown };
    if (typeof candidate.code === 'string') return candidate.code;
    current = candidate.cause;
  }
  return undefined;
}

describe('accounts wallet API (PostgreSQL)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let accounts: AccountsWalletService;
  let tokens: TokenService;
  let previousDatabaseUrl: string | undefined;
  let previousRabbitMqUrl: string | undefined;

  beforeAll(async () => {
    previousDatabaseUrl = process.env.DATABASE_URL;
    previousRabbitMqUrl = process.env.RABBITMQ_URL;
    process.env.RABBITMQ_URL = '';
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });
    process.env.DATABASE_URL = testDb.connectionUri;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PasswordHasher)
      .useValue({
        hash: vi.fn(async (password: string) => `test-hash:${password}`),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
    await app.init();
    accounts = app.get(AccountsWalletService);
    tokens = app.get(TokenService);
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
      if (previousRabbitMqUrl === undefined) {
        delete process.env.RABBITMQ_URL;
      } else {
        process.env.RABBITMQ_URL = previousRabbitMqUrl;
      }
      await testDb?.stop();
    }
  });

  async function createUser(
    role: Role,
    verificationStatus: 'BASIC' | 'VERIFIED' = 'BASIC',
  ): Promise<string> {
    return testDb.db.transaction(async (tx) => {
      const id = randomUUID();
      await tx.insert(users).values({
        id,
        role,
        verificationStatus,
        email: `${id}@example.test`,
      });
      await tx.insert(wallets).values({ userId: id });
      return id;
    });
  }

  async function issueToken(
    userId: string,
    claimedRole: Role,
  ): Promise<string> {
    const issued = await tokens.issue(userId, {
      claims: { role: claimedRole },
    });
    return issued.accessToken;
  }

  const registration = (overrides: Record<string, unknown> = {}) => ({
    fullName: '  Test User  ',
    email: `test-${randomUUID()}@example.test`,
    phone: `+201${randomInt(100_000_000, 1_000_000_000)}`,
    uniqueIdentifier: `id-${randomUUID()}`,
    password: 'a sufficiently long password',
    ...overrides,
  });

  it('registers a BASIC customer with exactly one wallet and hashes the password', async () => {
    const body = registration();
    const response = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send(body)
      .expect(201);

    expect(response.body).toMatchObject({
      name: 'Test User',
      email: body.email,
      phone: body.phone,
      role: 'customer',
      verificationStatus: 'BASIC',
      walletId: expect.any(String),
    });
    expect(response.body).not.toHaveProperty('uniqueIdentifier');
    expect(response.body).not.toHaveProperty('passwordHash');

    const [user] = await testDb.db
      .select()
      .from(users)
      .where(eq(users.email, body.email));
    const ownedWallets = await testDb.db
      .select()
      .from(wallets)
      .where(eq(wallets.userId, response.body.id));
    const audit = await testDb.db
      .select({ action: accountAuditEvents.action })
      .from(accountAuditEvents)
      .where(eq(accountAuditEvents.targetUserId, response.body.id));

    expect(user).toMatchObject({
      role: 'customer',
      verificationStatus: 'BASIC',
      passwordHash: `test-hash:${body.password}`,
    });
    expect(ownedWallets).toHaveLength(1);
    expect(ownedWallets[0]?.id).toBe(response.body.walletId);
    expect(audit.map(({ action }) => action)).toEqual([
      'account.registered',
      'wallet.created',
    ]);
  });

  it('rejects duplicate identity values and client-supplied privileges', async () => {
    const body = registration();
    await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send(body)
      .expect(201);

    await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ ...body, email: `other-${randomUUID()}@example.test` })
      .expect(409);

    await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ ...registration(), role: 'admin' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ ...registration(), verificationStatus: 'VERIFIED' })
      .expect(400);
  });

  it('rolls back user, wallet and audits when wallet creation fails', async () => {
    const body = registration();
    const auditCountBefore = await testDb.db
      .select({ id: accountAuditEvents.id })
      .from(accountAuditEvents)
      .where(eq(accountAuditEvents.action, 'account.registered'));
    await testDb.pool.query(`
      CREATE FUNCTION wallet.fail_wallet_insert() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'wallet unavailable'; END;
      $$ LANGUAGE plpgsql
    `);
    await testDb.pool.query(`
      CREATE TRIGGER fail_wallet_insert
      BEFORE INSERT ON wallet.wallets
      FOR EACH ROW EXECUTE FUNCTION wallet.fail_wallet_insert()
    `);

    try {
      await request(app.getHttpServer())
        .post('/v1/auth/register')
        .send(body)
        .expect(500);
    } finally {
      await testDb.pool.query(
        'DROP TRIGGER IF EXISTS fail_wallet_insert ON wallet.wallets',
      );
      await testDb.pool.query(
        'DROP FUNCTION IF EXISTS wallet.fail_wallet_insert()',
      );
    }

    const userRows = await testDb.db
      .select()
      .from(users)
      .where(eq(users.email, body.email));
    expect(userRows).toHaveLength(0);
    const auditRows = await testDb.db
      .select()
      .from(accountAuditEvents)
      .where(eq(accountAuditEvents.action, 'account.registered'));
    expect(auditRows).toHaveLength(auditCountBefore.length);
  });

  it('rolls back registration when its mandatory audit write fails', async () => {
    const body = registration();
    const auditCountBefore = await testDb.db
      .select({ id: accountAuditEvents.id })
      .from(accountAuditEvents)
      .where(eq(accountAuditEvents.action, 'account.registered'));
    await testDb.pool.query(`
      CREATE FUNCTION wallet.fail_account_audit() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'audit unavailable'; END;
      $$ LANGUAGE plpgsql
    `);
    await testDb.pool.query(`
      CREATE TRIGGER fail_account_audit
      BEFORE INSERT ON wallet.account_audit_events
      FOR EACH ROW EXECUTE FUNCTION wallet.fail_account_audit()
    `);

    try {
      await request(app.getHttpServer())
        .post('/v1/auth/register')
        .send(body)
        .expect(500);
    } finally {
      await testDb.pool.query(
        'DROP TRIGGER IF EXISTS fail_account_audit ON wallet.account_audit_events',
      );
      await testDb.pool.query(
        'DROP FUNCTION IF EXISTS wallet.fail_account_audit()',
      );
    }

    expect(
      await testDb.db.select().from(users).where(eq(users.email, body.email)),
    ).toHaveLength(0);
    expect(
      await testDb.db
        .select()
        .from(accountAuditEvents)
        .where(eq(accountAuditEvents.action, 'account.registered')),
    ).toHaveLength(auditCountBefore.length);
  });

  it('requires admin authorization and only upgrades BASIC users atomically', async () => {
    const adminId = await createUser(Role.Admin);
    const customerId = await createUser(Role.Customer);
    const adminToken = await issueToken(adminId, Role.Admin);
    const customerTokenWithAdminClaim = await issueToken(
      customerId,
      Role.Admin,
    );

    await request(app.getHttpServer())
      .patch(`/v1/admin/users/${customerId}/verification`)
      .set('Authorization', `Bearer ${customerTokenWithAdminClaim}`)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/v1/admin/users/${adminId}/verification`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);

    const upgraded = await request(app.getHttpServer())
      .patch(`/v1/admin/users/${customerId}/verification`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(upgraded.body).toEqual({
      userId: customerId,
      verificationStatus: 'VERIFIED',
    });

    await request(app.getHttpServer())
      .patch(`/v1/admin/users/${customerId}/verification`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);

    const [audit] = await testDb.db
      .select()
      .from(accountAuditEvents)
      .where(eq(accountAuditEvents.action, 'account.verification.upgraded'));
    expect(audit).toMatchObject({
      actorUserId: adminId,
      targetUserId: customerId,
      previousState: { verificationStatus: 'BASIC' },
      newState: { verificationStatus: 'VERIFIED' },
    });
  });

  it('configures limits, enforces exact Cairo-day quotas, and serializes concurrent reservations', async () => {
    const adminId = await createUser(Role.Admin);
    const basicUserId = await createUser(Role.Customer);
    const verifiedUserId = await createUser(Role.Customer, 'VERIFIED');
    const adminToken = await issueToken(adminId, Role.Admin);

    await request(app.getHttpServer())
      .get('/v1/admin/transaction-limits')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
      .expect({ configured: false, limits: null });

    await expect(
      accounts.reservePaymentLimit({
        userId: basicUserId,
        reference: randomUUID(),
        amount: '1.00',
      }),
    ).rejects.toMatchObject({ code: 'TRANSACTION_LIMITS_NOT_CONFIGURED' });

    const limits = {
      basic: {
        maxTransactionAmount: '10.00',
        maxDailyAmount: '0.30',
        maxDailyCount: 2,
      },
      verified: {
        maxTransactionAmount: '100.00',
        maxDailyAmount: '200.00',
        maxDailyCount: 10,
      },
    };

    await request(app.getHttpServer())
      .put('/v1/admin/transaction-limits')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(limits)
      .expect(200)
      .expect(limits);

    const first = await accounts.reservePaymentLimit({
      userId: basicUserId,
      reference: randomUUID(),
      amount: '0.10',
    });
    await accounts.reservePaymentLimit({
      userId: basicUserId,
      reference: randomUUID(),
      amount: '0.20',
    });
    await expect(
      accounts.reservePaymentLimit({
        userId: basicUserId,
        reference: randomUUID(),
        amount: '0.01',
      }),
    ).rejects.toMatchObject({
      code: 'DAILY_TRANSACTION_COUNT_LIMIT_EXCEEDED',
    });

    await accounts.updatePaymentStatus(first.reference, 'FAILED');
    await accounts.reservePaymentLimit({
      userId: basicUserId,
      reference: randomUUID(),
      amount: '0.01',
    });

    await expect(
      accounts.reservePaymentLimit({
        userId: basicUserId,
        reference: randomUUID(),
        amount: '10.01',
      }),
    ).rejects.toMatchObject({
      code: 'TRANSACTION_AMOUNT_LIMIT_EXCEEDED',
    });
    await expect(
      accounts.reservePaymentLimit({
        userId: verifiedUserId,
        reference: randomUUID(),
        amount: '50.00',
      }),
    ).resolves.toMatchObject({ userId: verifiedUserId, amount: '50.00' });

    const concurrentUserId = await createUser(Role.Customer);
    const singleTransactionLimit = {
      ...limits,
      basic: { ...limits.basic, maxDailyAmount: '100.00', maxDailyCount: 1 },
    };
    await accounts.setTransactionLimits(singleTransactionLimit, adminId);
    const results = await Promise.allSettled([
      accounts.reservePaymentLimit({
        userId: concurrentUserId,
        reference: randomUUID(),
        amount: '1.00',
      }),
      accounts.reservePaymentLimit({
        userId: concurrentUserId,
        reference: randomUUID(),
        amount: '1.00',
      }),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1);
    expect(
      await testDb.db
        .select()
        .from(paymentLimitTransactions)
        .where(eq(paymentLimitTransactions.userId, concurrentUserId)),
    ).toHaveLength(1);
  });

  it('audits limit changes atomically and prevents audit edits or deletes', async () => {
    const adminId = await createUser(Role.Admin);
    const adminToken = await issueToken(adminId, Role.Admin);
    const limits = {
      basic: {
        maxTransactionAmount: '10.00',
        maxDailyAmount: '20.00',
        maxDailyCount: 2,
      },
      verified: {
        maxTransactionAmount: '100.00',
        maxDailyAmount: '200.00',
        maxDailyCount: 10,
      },
    };

    await request(app.getHttpServer())
      .put('/v1/admin/transaction-limits')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ...limits, basic: { ...limits.basic, maxDailyCount: 0 } })
      .expect(400);

    await request(app.getHttpServer())
      .put('/v1/admin/transaction-limits')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(limits)
      .expect(200);

    await testDb.pool.query(`
      CREATE FUNCTION wallet.fail_limit_audit() RETURNS trigger AS $$
      BEGIN
        IF NEW.action = 'transaction_limits.updated' THEN
          RAISE EXCEPTION 'audit unavailable';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await testDb.pool.query(`
      CREATE TRIGGER fail_limit_audit
      BEFORE INSERT ON wallet.account_audit_events
      FOR EACH ROW EXECUTE FUNCTION wallet.fail_limit_audit()
    `);
    try {
      await request(app.getHttpServer())
        .put('/v1/admin/transaction-limits')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          ...limits,
          basic: { ...limits.basic, maxDailyCount: 7 },
        })
        .expect(500);
    } finally {
      await testDb.pool.query(
        'DROP TRIGGER IF EXISTS fail_limit_audit ON wallet.account_audit_events',
      );
      await testDb.pool.query(
        'DROP FUNCTION IF EXISTS wallet.fail_limit_audit()',
      );
    }
    await request(app.getHttpServer())
      .get('/v1/admin/transaction-limits')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
      .expect({ configured: true, limits });

    const [audit] = await testDb.db
      .select()
      .from(accountAuditEvents)
      .where(
        and(
          eq(accountAuditEvents.action, 'transaction_limits.updated'),
          eq(accountAuditEvents.actorUserId, adminId),
        ),
      );
    expect(audit).toMatchObject({
      actorUserId: adminId,
      previousState: expect.any(Object),
      newState: limits,
    });

    const updateError = await testDb.db
      .update(accountAuditEvents)
      .set({ action: 'tampered' })
      .where(eq(accountAuditEvents.id, audit!.id))
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(postgresErrorCode(updateError)).toBe('55000');

    const deleteError = await testDb.db
      .delete(accountAuditEvents)
      .where(eq(accountAuditEvents.id, audit!.id))
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(postgresErrorCode(deleteError)).toBe('55000');
  });

  it('requires every newly-created user to have one wallet at commit', async () => {
    const userId = randomUUID();
    let error: unknown;
    try {
      await testDb.db.insert(users).values({
        id: userId,
        role: Role.Customer,
      });
    } catch (caught) {
      error = caught;
    }
    expect(postgresErrorCode(error)).toBe('23514');

    const usersForId = await testDb.db
      .select()
      .from(users)
      .where(eq(users.id, userId));
    expect(usersForId).toHaveLength(0);
  });
});
