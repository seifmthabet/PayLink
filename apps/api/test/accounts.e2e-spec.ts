import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher, TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { Role } from '../src/common/auth/roles.enum.js';
import type { DatabaseExecutor } from '../src/database/index.js';
import {
  AUDIT_TRANSACTION_FACTORY,
  type AuditEvent,
  type AuditPort,
} from '../src/modules/audit/index.js';
import {
  FRAUD_SETTINGS_PORT,
  type FraudSettingsProvider,
} from '../src/modules/settings/index.js';
import { DrizzleAudit } from '../src/modules/audit/infrastructure/drizzle-audit.adapter.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

/**
 * Registration, login, `/me` and admin verification against a real PostgreSQL
 * with the real migrations. The audit factory is wrapped so one test can force
 * the audit write to fail and prove the account and wallet roll back.
 */
describe('Accounts and authentication (e2e)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let previousDatabaseUrl: string | undefined;
  let adminToken: string;
  let supportToken: string;
  let customerToken: string;
  let auditFails = false;
  let counter = 0;

  const auditPort: AuditFactoryOverride = {
    forTransaction(transaction: unknown): AuditPort {
      const real = new DrizzleAudit(transaction as DatabaseExecutor);
      return {
        async record(event: AuditEvent): Promise<void> {
          if (auditFails) {
            throw new Error('audit store unavailable');
          }
          await real.record(event);
        },
      };
    },
  };

  const unique = (): number => {
    counter += 1;
    return counter;
  };

  const registrationPayload = (
    overrides: Partial<RegistrationPayload> = {},
  ): RegistrationPayload => {
    const id = unique();
    return {
      name: 'Ada Lovelace',
      email: `ada.${Date.now()}.${id}@example.test`,
      phone: `+2010${String(id).padStart(8, '0')}`,
      identifier: `ada.${Date.now()}.${id}`,
      password: 'correct horse battery',
      ...overrides,
    };
  };

  const register = (payload: RegistrationPayload) =>
    request(app.getHttpServer()).post('/v1/auth/register').send(payload);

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
      .useValue(auditPort)
      .compile();

    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
    await app.init();

    const tokens = app.get(TokenService);
    adminToken = (
      await tokens.issue('admin-e2e', { claims: { role: Role.Admin } })
    ).accessToken;
    supportToken = (
      await tokens.issue('support-e2e', { claims: { role: Role.Support } })
    ).accessToken;
    customerToken = (
      await tokens.issue('customer-e2e', { claims: { role: Role.Customer } })
    ).accessToken;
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

  describe('registration', () => {
    const payload = registrationPayload();
    let userId: string;
    let walletId: string;

    it('creates the account, its wallet and one audit row atomically', async () => {
      const response = await register(payload).expect(201);

      expect(response.body).toMatchObject({
        tokenType: 'Bearer',
        user: {
          name: payload.name,
          email: payload.email,
          phone: payload.phone,
          role: 'customer',
          status: 'active',
          verificationLevel: 'basic',
        },
      });
      expect(typeof response.body.accessToken).toBe('string');
      expect(typeof response.body.expiresIn).toBe('number');
      userId = response.body.user.id;

      const account = await testDb.pool.query<{
        status: string;
        verification_level: string;
        password_hash: string;
      }>(
        'SELECT status, verification_level, password_hash FROM accounts.account WHERE id = $1',
        [userId],
      );
      expect(account.rows[0]).toMatchObject({
        status: 'active',
        verification_level: 'basic',
      });
      expect(account.rows[0]!.password_hash).not.toBe(payload.password);
      expect(account.rows[0]!.password_hash).toContain('$scrypt$');

      const wallet = await testDb.pool.query<{
        id: string;
        account_id: string;
        wallet_type: string;
        currency: string;
      }>(
        'SELECT id, account_id, wallet_type, currency FROM wallet.wallets WHERE account_id = $1',
        [userId],
      );
      expect(wallet.rows).toHaveLength(1);
      expect(wallet.rows[0]).toMatchObject({
        account_id: userId,
        wallet_type: 'CUSTOMER',
        currency: 'EGP',
      });
      walletId = wallet.rows[0]!.id;

      const audit = await testDb.pool.query<{
        action: string;
        actor_id: string;
        actor_type: string;
        correlation_id: string;
        details: { walletId: string; verificationLevel: string };
      }>(
        'SELECT action, actor_id, actor_type, correlation_id, details FROM audit.audit_log WHERE entity_id = $1',
        [userId],
      );
      expect(audit.rows).toHaveLength(1);
      expect(audit.rows[0]).toMatchObject({
        action: 'account.customer.registered',
        actor_id: userId,
        actor_type: 'USER',
        correlation_id: userId,
        details: { walletId, verificationLevel: 'basic' },
      });

      const walletAudit = await testDb.pool.query<{
        action: string;
        actor_id: string;
        actor_type: string;
        correlation_id: string;
      }>(
        "SELECT action, actor_id, actor_type, correlation_id FROM audit.audit_log WHERE entity_type = 'wallet' AND entity_id = $1",
        [walletId],
      );
      expect(walletAudit.rows).toEqual([
        {
          action: 'wallet.created',
          actor_id: userId,
          actor_type: 'USER',
          correlation_id: userId,
        },
      ]);
    });

    it('links the wallet to the account through account_id and not a legacy user_id', async () => {
      const columns = await testDb.pool.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'wallet' AND table_name = 'wallets'`,
      );
      const names = columns.rows.map((row) => row.column_name);
      expect(names).toContain('account_id');
      expect(names).not.toContain('user_id');

      const legacy = await testDb.pool.query<{ exists: boolean }>(
        `SELECT to_regclass('wallet.users') IS NOT NULL AS exists`,
      );
      expect(legacy.rows[0]!.exists).toBe(false);
    });

    it('rejects a duplicate identifier with 409 and writes nothing else', async () => {
      const duplicate = registrationPayload({
        identifier: payload.identifier,
      });

      const response = await register(duplicate).expect(409);
      expect(response.body.code).toBe('ACCOUNT_IDENTIFIER_TAKEN');

      const accounts = await testDb.pool.query<{ count: string }>(
        'SELECT count(*) FROM accounts.account WHERE identifier = $1',
        [payload.identifier],
      );
      expect(accounts.rows[0]!.count).toBe('1');

      const auditRows = await testDb.pool.query<{ count: string }>(
        "SELECT count(*) FROM audit.audit_log WHERE action = 'account.customer.registered'",
      );
      expect(auditRows.rows[0]!.count).toBe('1');
    });

    it('rejects a duplicate phone with 409', async () => {
      const duplicate = registrationPayload({ phone: payload.phone });

      const response = await register(duplicate).expect(409);
      expect(response.body.code).toBe('ACCOUNT_PHONE_TAKEN');
    });

    it('rejects an invalid body with 422', async () => {
      const invalid = registrationPayload({ email: 'not-an-email' });

      await register(invalid).expect(422);
    });

    it('exposes the account and Basic limits on GET /v1/auth/me', async () => {
      const login = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ identifier: payload.identifier, password: payload.password })
        .expect(200);

      const response = await request(app.getHttpServer())
        .get('/v1/auth/me')
        .set('Authorization', `Bearer ${login.body.accessToken}`)
        .expect(200);

      expect(response.body.user).toMatchObject({
        id: userId,
        verificationLevel: 'basic',
      });
      expect(response.body.limits).toEqual({
        singlePaymentLimit: '5000.00',
        dailyLimit: '5000.00',
      });
    });

    it('rejects anonymous and invalid-token callers on GET /v1/auth/me', async () => {
      await request(app.getHttpServer()).get('/v1/auth/me').expect(401);

      await request(app.getHttpServer())
        .get('/v1/auth/me')
        .set('Authorization', 'Bearer not-a-token')
        .expect(401);
    });

    it('stops the account and wallet from committing when the audit write fails', async () => {
      const failing = registrationPayload();
      auditFails = true;

      try {
        await register(failing).expect(500);
      } finally {
        auditFails = false;
      }

      const account = await testDb.pool.query<{ id: string }>(
        'SELECT id FROM accounts.account WHERE identifier = $1',
        [failing.identifier],
      );
      expect(account.rows).toHaveLength(0);

      const wallet = await testDb.pool.query<{ count: string }>(
        'SELECT count(*) FROM wallet.wallets w JOIN accounts.account a ON a.id = w.account_id WHERE a.identifier = $1',
        [failing.identifier],
      );
      expect(wallet.rows[0]!.count).toBe('0');
    });
  });

  describe('login', () => {
    const payload = registrationPayload();

    beforeAll(async () => {
      await register(payload).expect(201);
    });

    it('returns a token for the correct password', async () => {
      const response = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ identifier: payload.identifier, password: payload.password })
        .expect(200);

      expect(response.body).toMatchObject({
        tokenType: 'Bearer',
        user: { email: payload.email },
      });
    });

    it('returns INVALID_CREDENTIALS for a wrong password or an unknown identifier and records independent security audit events', async () => {
      const wrong = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ identifier: payload.identifier, password: 'wrong-password' })
        .expect(401);
      expect(wrong.body.code).toBe('INVALID_CREDENTIALS');

      const unknown = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ identifier: 'missing-account', password: 'wrong-password' })
        .expect(401);
      expect(unknown.body.code).toBe('INVALID_CREDENTIALS');

      const securityRows = await testDb.pool.query<{
        action: string;
        actor_id: string | null;
        actor_type: string;
        reason: string | null;
        details: Record<string, unknown>;
      }>(
        "SELECT action, actor_id, actor_type, reason, details FROM audit.audit_log WHERE action = 'account.login.failed' ORDER BY created_at DESC LIMIT 2",
      );
      expect(securityRows.rows).toHaveLength(2);
      expect(securityRows.rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            action: 'account.login.failed',
            actor_id: null,
            actor_type: 'SYSTEM',
            reason: 'INVALID_CREDENTIALS',
            details: expect.objectContaining({
              errorCode: 'INVALID_CREDENTIALS',
            }),
          }),
        ]),
      );
    });

    it('returns ACCOUNT_BLOCKED for a blocked account with the right password and records a security audit event', async () => {
      await testDb.pool.query(
        `UPDATE accounts.account SET status = 'blocked' WHERE identifier = $1`,
        [payload.identifier],
      );

      const response = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ identifier: payload.identifier, password: payload.password })
        .expect(403);
      expect(response.body.code).toBe('ACCOUNT_BLOCKED');

      const blockedAudit = await testDb.pool.query<{
        actor_id: string | null;
        actor_type: string;
        reason: string | null;
      }>(
        "SELECT actor_id, actor_type, reason FROM audit.audit_log WHERE action = 'account.login.failed' AND reason = 'ACCOUNT_BLOCKED'",
      );
      expect(blockedAudit.rows).toEqual([
        {
          actor_id: null,
          actor_type: 'SYSTEM',
          reason: 'ACCOUNT_BLOCKED',
        },
      ]);
    });
  });

  describe('admin verification', () => {
    const payload = registrationPayload();
    let customerId: string;
    let customerToken: string;

    beforeAll(async () => {
      const registration = await register(payload).expect(201);
      customerId = registration.body.user.id;
      customerToken = registration.body.accessToken;
    });

    it('rejects non-admin callers with 403 and anonymous callers with 401', async () => {
      await request(app.getHttpServer())
        .post(`/v1/admin/users/${customerId}/verification`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ level: 'verified' })
        .expect(403);

      await request(app.getHttpServer())
        .post(`/v1/admin/users/${customerId}/verification`)
        .send({ level: 'verified' })
        .expect(401);
    });

    it('returns 404 for an unknown account', async () => {
      const response = await request(app.getHttpServer())
        .post(`/v1/admin/users/${randomUUID()}/verification`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ level: 'verified' })
        .expect(404);
      expect(response.body.code).toBe('ACCOUNT_NOT_FOUND');
    });

    it('rejects verification of a non-customer account with 422', async () => {
      const agentId = randomUUID();
      await testDb.pool.query(
        `INSERT INTO accounts.account (id, role, name) VALUES ($1, 'agent', 'Agent')`,
        [agentId],
      );

      const response = await request(app.getHttpServer())
        .post(`/v1/admin/users/${agentId}/verification`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ level: 'verified' })
        .expect(422);
      expect(response.body.code).toBe('ONLY_CUSTOMERS_HAVE_VERIFICATION');
    });

    it('upgrades basic to verified and audits the before/after snapshot', async () => {
      const response = await request(app.getHttpServer())
        .post(`/v1/admin/users/${customerId}/verification`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ level: 'verified' })
        .expect(200);

      expect(response.body).toMatchObject({
        id: customerId,
        verificationLevel: 'verified',
      });

      const audit = await testDb.pool.query<{
        actor_id: string;
        details: { before: string; after: string };
      }>(
        `SELECT actor_id, details FROM audit.audit_log WHERE action = 'account.verification.changed' AND entity_id = $1`,
        [customerId],
      );
      expect(audit.rows).toHaveLength(1);
      expect(audit.rows[0]).toMatchObject({
        actor_id: 'admin-e2e',
        details: { before: 'basic', after: 'verified' },
      });

      const me = await request(app.getHttpServer())
        .get('/v1/auth/me')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      expect(me.body.limits).toEqual({
        singlePaymentLimit: '50000.00',
        dailyLimit: '30000.00',
      });
    });

    it('treats a same-level change as a no-op with no audit row', async () => {
      const response = await request(app.getHttpServer())
        .post(`/v1/admin/users/${customerId}/verification`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ level: 'verified' })
        .expect(200);
      expect(response.body.verificationLevel).toBe('verified');

      const audit = await testDb.pool.query<{ count: string }>(
        `SELECT count(*) FROM audit.audit_log WHERE action = 'account.verification.changed' AND entity_id = $1`,
        [customerId],
      );
      expect(audit.rows[0]!.count).toBe('1');
    });

    it('keeps the audit trail append-only', async () => {
      const { rows } = await testDb.pool.query<{ id: string }>(
        'SELECT id FROM audit.audit_log LIMIT 1',
      );

      await expect(
        testDb.pool.query('UPDATE audit.audit_log SET action = $1 WHERE id = $2', [
          'changed',
          rows[0]!.id,
        ]),
      ).rejects.toMatchObject({ code: '55000' });

      await expect(
        testDb.pool.query('DELETE FROM audit.audit_log WHERE id = $1', [
          rows[0]!.id,
        ]),
      ).rejects.toMatchObject({ code: '55000' });
    });
  });

  describe('password hashing adapter', () => {
    it('verifies a hash produced by the same adapter and rejects the wrong password', async () => {
      const hasher = app.get(PasswordHasher);
      const hash = await hasher.hash('correct horse battery');

      await expect(hasher.verify('correct horse battery', hash)).resolves.toBe(
        true,
      );
      await expect(hasher.verify('wrong', hash)).resolves.toBe(false);
    });

    describe('fraud settings and support account status', () => {
      it('retrieves and updates fraud settings for Admin only', async () => {
        const list = await request(app.getHttpServer())
          .get('/v1/admin/settings')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200);
        expect(list.body.data).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ key: 'fraud.basic_daily_limit' }),
            expect.objectContaining({ key: 'fraud.verified_daily_limit' }),
            expect.objectContaining({ key: 'fraud.minimum_payment_amount' }),
            expect.objectContaining({ key: 'fraud.maximum_payment_amount' }),
          ]),
        );

        await request(app.getHttpServer())
          .put('/v1/admin/settings/fraud.basic_daily_limit')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ value: '6000.00' })
          .expect(200);

        const provider = app.get(FRAUD_SETTINGS_PORT) as FraudSettingsProvider;
        await expect(provider.getFraudSettings()).resolves.toMatchObject({
          basicDailyLimit: '6000.00',
        });

        await request(app.getHttpServer())
          .put('/v1/admin/settings/fraud.minimum_payment_amount')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ value: '10001.00' })
          .expect(422);

        await request(app.getHttpServer())
          .put('/v1/admin/settings/fraud.basic_daily_limit')
          .set('Authorization', `Bearer ${customerToken}`)
          .send({ value: '7000.00' })
          .expect(403);
      });

      it('blocks and unblocks an account transactionally without duplicate audit', async () => {
        const registration = await register(registrationPayload()).expect(201);
        const accountId = registration.body.user.id;

        await request(app.getHttpServer())
          .post(`/v1/support/accounts/${accountId}/block`)
          .set('Authorization', `Bearer ${customerToken}`)
          .send({ reason: 'Unauthorized attempt' })
          .expect(403);

        const blocked = await request(app.getHttpServer())
          .post(`/v1/support/accounts/${accountId}/block`)
          .set('Authorization', `Bearer ${supportToken}`)
          .send({ reason: 'Suspicious activity' })
          .expect(200);
        expect(blocked.body).toMatchObject({
          id: accountId,
          status: 'blocked',
          verificationLevel: 'basic',
        });

        await request(app.getHttpServer())
          .post(`/v1/support/accounts/${accountId}/block`)
          .set('Authorization', `Bearer ${supportToken}`)
          .send({ reason: 'Repeated request' })
          .expect(200);

        const blockedAudit = await testDb.pool.query<{ count: string }>(
          `SELECT count(*) FROM audit.audit_log
           WHERE action = 'ACCOUNT_BLOCKED' AND entity_id = $1`,
          [accountId],
        );
        expect(blockedAudit.rows[0]!.count).toBe('1');

        const unblocked = await request(app.getHttpServer())
          .post(`/v1/support/accounts/${accountId}/unblock`)
          .set('Authorization', `Bearer ${supportToken}`)
          .send({ reason: 'Review completed' })
          .expect(200);
        expect(unblocked.body).toMatchObject({
          id: accountId,
          status: 'active',
          verificationLevel: 'basic',
        });

        const audit = await testDb.pool.query<{
          actor_id: string;
          reason: string;
        }>(
          `SELECT actor_id, reason FROM audit.audit_log
           WHERE action = 'ACCOUNT_UNBLOCKED' AND entity_id = $1`,
          [accountId],
        );
        expect(audit.rows).toEqual([
          {
            actor_id: 'support-e2e',
            reason: 'Review completed',
          },
        ]);
      });

      it('exposes the support user block/unblock aliases with the same rules and audit', async () => {
        const registration = await register(registrationPayload()).expect(201);
        const accountId = registration.body.user.id;

        await request(app.getHttpServer())
          .post(`/v1/support/users/${accountId}/block`)
          .set('Authorization', `Bearer ${customerToken}`)
          .send({ reason: 'Not allowed' })
          .expect(403);

        await request(app.getHttpServer())
          .post(`/v1/support/users/${accountId}/block`)
          .set('Authorization', `Bearer ${supportToken}`)
          .send({})
          .expect(422);

        await request(app.getHttpServer())
          .post(`/v1/support/users/${randomUUID()}/block`)
          .set('Authorization', `Bearer ${supportToken}`)
          .send({ reason: 'Unknown account' })
          .expect(404);

        const blocked = await request(app.getHttpServer())
          .post(`/v1/support/users/${accountId}/block`)
          .set('Authorization', `Bearer ${supportToken}`)
          .send({ reason: 'Alias block' })
          .expect(200);
        expect(blocked.body).toMatchObject({
          id: accountId,
          status: 'blocked',
        });

        const unblocked = await request(app.getHttpServer())
          .post(`/v1/support/users/${accountId}/unblock`)
          .set('Authorization', `Bearer ${supportToken}`)
          .send({ reason: 'Alias unblock' })
          .expect(200);
        expect(unblocked.body).toMatchObject({
          id: accountId,
          status: 'active',
        });

        const audit = await testDb.pool.query<{ action: string; reason: string }>(
          `SELECT action, reason FROM audit.audit_log
           WHERE entity_id = $1 AND action IN ('ACCOUNT_BLOCKED', 'ACCOUNT_UNBLOCKED')
           ORDER BY created_at ASC`,
          [accountId],
        );
        expect(audit.rows).toEqual([
          { action: 'ACCOUNT_BLOCKED', reason: 'Alias block' },
          { action: 'ACCOUNT_UNBLOCKED', reason: 'Alias unblock' },
        ]);
      });
    });
  });
});

interface RegistrationPayload {
  name: string;
  email: string;
  phone: string;
  identifier: string;
  password: string;
}

interface AuditFactoryOverride {
  forTransaction(transaction: unknown): AuditPort;
}
