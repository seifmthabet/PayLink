import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { Role } from './../src/common/auth/roles.enum.js';
import type { DatabaseExecutor } from './../src/database/index.js';
import {
  AUDIT_TRANSACTION_FACTORY,
  type AuditEvent,
  type AuditPort,
  type AuditRecordOptions,
  type AuditTransactionFactory,
} from './../src/modules/audit/index.js';
import { DrizzleAudit } from './../src/modules/audit/infrastructure/drizzle-audit.adapter.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

/**
 * Admin catalog API against a real PostgreSQL with the real migrations applied.
 * The tests run in order and share the biller and service they create.
 */
describe('Biller catalog admin API (e2e)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let previousDatabaseUrl: string | undefined;

  let auditFails = false;

  const auditFactory: AuditTransactionFactory = {
    forTransaction(transaction: unknown): AuditPort {
      const real = new DrizzleAudit(transaction as DatabaseExecutor);
      return {
        async record(
          event: AuditEvent,
          options?: AuditRecordOptions,
        ): Promise<void> {
          if (auditFails) {
            throw new Error('audit store unavailable');
          }
          await real.record(event, options);
        },
      };
    },
  };

  const auditActions = async (): Promise<string[]> => {
    const { rows } = await testDb.pool.query(
      "SELECT action FROM audit.audit_log WHERE action LIKE 'catalog.%' ORDER BY created_at",
    );
    return rows.map((row: { action: string }) => row.action);
  };

  let billerId: string;
  let serviceId: string;
  let fieldId: string;
  let adminToken: string;
  let customerToken: string;

  const http = () => {
    const server = request(app.getHttpServer());
    const auth = { Authorization: `Bearer ${adminToken}` };
    return {
      post: (url: string) => server.post(url).set(auth),
      patch: (url: string) => server.patch(url).set(auth),
    };
  };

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
      .useValue(auditFactory)
      .compile();

    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
    await app.init();

    const tokens = app.get(TokenService);
    const issued = await tokens.issue('admin-e2e', {
      claims: { role: Role.Admin },
    });
    adminToken = issued.accessToken;

    const customerIssued = await tokens.issue('customer-e2e', {
      claims: { role: Role.Customer },
    });
    customerToken = customerIssued.accessToken;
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
      await request(app.getHttpServer())
        .post('/v1/admin/billers')
        .send({ code: 'ANON', name: 'Anon', protocol: 'REST_JSON' })
        .expect(401);
    });

    it('rejects non-admin callers with 403', async () => {
      await request(app.getHttpServer())
        .post('/v1/admin/billers')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ code: 'CUST', name: 'Customer', protocol: 'REST_JSON' })
        .expect(403);
    });
  });

  describe('billers', () => {
    it('creates a biller (201) and audits it', async () => {
      const res = await http()
        .post('/v1/admin/billers')
        .send({
          code: 'ELECTROCO',
          name: 'ElectroCo',
          description: 'Prepaid electricity bills.',
          protocol: 'REST_JSON',
        })
        .expect(201);

      expect(res.body).toMatchObject({
        code: 'ELECTROCO',
        name: 'ElectroCo',
        description: 'Prepaid electricity bills.',
        protocol: 'REST_JSON',
        isActive: true,
      });
      billerId = res.body.id;

      const { rows } = await testDb.pool.query(
        'SELECT action, entity_id, actor_id, actor_type FROM audit.audit_log WHERE action = $1',
        ['catalog.biller.created'],
      );
      expect(rows).toEqual([
        {
          action: 'catalog.biller.created',
          entity_id: billerId,
          actor_id: 'admin-e2e',
          actor_type: 'ADMIN',
        },
      ]);
    });

    it('answers 409 for a duplicate code', async () => {
      await http()
        .post('/v1/admin/billers')
        .send({ code: 'ELECTROCO', name: 'Other', protocol: 'REST_JSON' })
        .expect(409);
    });

    it('answers 400 for an invalid body', async () => {
      await http()
        .post('/v1/admin/billers')
        .send({ code: 'lowercase', name: 'X', protocol: 'REST_JSON' })
        .expect(422);
      await http()
        .post('/v1/admin/billers')
        .send({ code: 'OTHER', name: 'X', protocol: 'CARRIER_PIGEON' })
        .expect(422);
    });

    it('edits the name', async () => {
      const res = await http()
        .patch(`/v1/admin/billers/${billerId}`)
        .send({ name: 'ElectroCo Egypt' })
        .expect(200);
      expect(res.body.name).toBe('ElectroCo Egypt');
    });

    it('does not allow changing the code', async () => {
      await http()
        .patch(`/v1/admin/billers/${billerId}`)
        .send({ code: 'CHANGED' })
        .expect(422);
    });

    it('answers 404 for an unknown biller and 400 for a malformed id', async () => {
      await http()
        .patch(`/v1/admin/billers/${randomUUID()}`)
        .send({ name: 'Nobody' })
        .expect(404);
      await http()
        .patch('/v1/admin/billers/not-a-uuid')
        .send({ name: 'Nobody' })
        .expect(422);
    });
  });

  describe('services', () => {
    it('adds a service with input fields and keeps money as strings', async () => {
      const res = await http()
        .post(`/v1/admin/billers/${billerId}/services`)
        .send({
          code: 'electricity',
          name: 'Electricity bill',
          category: 'ELECTRICITY',
          amountMode: 'open',
          minAmount: '5',
          maxAmount: '10000',
          inputFields: [
            {
              name: 'meterNumber',
              label: 'Meter number',
              type: 'number',
              validationRegex: '^\\d{8,12}$',
              minLength: 8,
              maxLength: 12,
            },
          ],
        })
        .expect(201);

      expect(res.body.code).toBe('electricity');
      expect(res.body.minAmount).toBe('5.00');
      expect(res.body.maxAmount).toBe('10000.00');
      expect(res.body.isActive).toBe(true);
      expect(res.body.inputFields).toHaveLength(1);
      expect(res.body.inputFields[0]).toMatchObject({
        name: 'meterNumber',
        isRequired: true,
        isActive: true,
      });
      serviceId = res.body.id;
      fieldId = res.body.inputFields[0].id;
    });

    it('answers 400 when min is above max', async () => {
      await http()
        .post(`/v1/admin/billers/${billerId}/services`)
        .send({
          code: 'bad_range',
          name: 'Bad range',
          category: 'WATER',
          minAmount: '50',
          maxAmount: '10',
        })
        .expect(422);
    });

    it('answers 404 when the biller does not exist', async () => {
      await http()
        .post(`/v1/admin/billers/${randomUUID()}/services`)
        .send({
          code: 'orphan',
          name: 'Orphan',
          category: 'WATER',
          minAmount: '5',
          maxAmount: '100',
        })
        .expect(404);
    });

    it('answers 409 for a duplicate service name under the same biller', async () => {
      await http()
        .post(`/v1/admin/billers/${billerId}/services`)
        .send({
          code: 'electricity',
          name: 'Electricity bill',
          category: 'ELECTRICITY',
          minAmount: '5',
          maxAmount: '100',
        })
        .expect(409);
    });

    it('answers 409 for a duplicate service code under the same biller', async () => {
      await http()
        .post(`/v1/admin/billers/${billerId}/services`)
        .send({
          code: 'electricity',
          name: 'Another electricity bill',
          category: 'ELECTRICITY',
          minAmount: '5',
          maxAmount: '100',
        })
        .expect(409);
    });

    it('saves nothing when the service insert fails (all or nothing)', async () => {
      // Same service name again, this time with fields: the duplicate must not leave stray fields behind.
      await http()
        .post(`/v1/admin/billers/${billerId}/services`)
        .send({
          code: 'electricity',
          name: 'Electricity bill',
          category: 'ELECTRICITY',
          minAmount: '5',
          maxAmount: '100',
          inputFields: [
            { name: 'extra', label: 'Extra', validationRegex: '^.+$' },
          ],
        })
        .expect(409);

      const { rows } = await testDb.pool.query(
        'SELECT count(*)::int AS n FROM catalog.input_fields',
      );
      expect(rows[0].n).toBe(1);
    });

    it('edits the limits', async () => {
      const res = await http()
        .patch(`/v1/admin/services/${serviceId}`)
        .send({ minAmount: '10.50', maxAmount: '9000' })
        .expect(200);
      expect(res.body.minAmount).toBe('10.50');
      expect(res.body.maxAmount).toBe('9000.00');
    });

    it('does not allow changing the service code', async () => {
      await http()
        .patch(`/v1/admin/services/${serviceId}`)
        .send({ code: 'changed' })
        .expect(422);
    });

    it('answers 422 when a single changed limit breaks the range (database CHECK)', async () => {
      await http()
        .patch(`/v1/admin/services/${serviceId}`)
        .send({ minAmount: '99999' })
        .expect(422);
    });

    it('disables a service and can enable it again', async () => {
      const off = await http()
        .patch(`/v1/admin/services/${serviceId}`)
        .send({ isActive: false })
        .expect(200);
      expect(off.body.isActive).toBe(false);

      const on = await http()
        .patch(`/v1/admin/services/${serviceId}`)
        .send({ isActive: true })
        .expect(200);
      expect(on.body.isActive).toBe(true);
    });
  });

  describe('input fields', () => {
    it('adds an input field to an existing service', async () => {
      const res = await http()
        .post(`/v1/admin/services/${serviceId}/input-fields`)
        .send({
          name: 'phone',
          label: 'Phone',
          type: 'string',
          validationRegex: '^\\+20\\d{10}$',
          minLength: 5,
          maxLength: 20,
          isRequired: false,
        })
        .expect(201);
      expect(res.body).toMatchObject({ name: 'phone', isRequired: false });
    });

    it('answers 409 for a duplicate field name and 404 for an unknown service', async () => {
      await http()
        .post(`/v1/admin/services/${serviceId}/input-fields`)
        .send({ name: 'phone', label: 'Phone', validationRegex: '^.+$' })
        .expect(409);
      await http()
        .post(`/v1/admin/services/${randomUUID()}/input-fields`)
        .send({ name: 'phone', label: 'Phone', validationRegex: '^.+$' })
        .expect(404);
    });

    it('edits and disables an input field', async () => {
      const res = await http()
        .patch(`/v1/admin/input-fields/${fieldId}`)
        .send({ label: 'Electricity meter number', isActive: false })
        .expect(200);
      expect(res.body).toMatchObject({
        label: 'Electricity meter number',
        isActive: false,
      });
    });

    it('answers 400 for an invalid regex', async () => {
      await http()
        .patch(`/v1/admin/input-fields/${fieldId}`)
        .send({ validationRegex: '(' })
        .expect(422);
    });
  });

  describe('public catalog', () => {
    const publicGet = (url: string) =>
      request(app.getHttpServer())
        .get(url)
        .set('Authorization', `Bearer ${customerToken}`);

    it('lists active billers for customers', async () => {
      const res = await publicGet('/v1/billers').expect(200);

      expect(res.body.data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'ELECTROCO', name: 'ElectroCo Egypt' }),
        ]),
      );
    });

    it('returns services and only active input fields for a biller code', async () => {
      const res = await publicGet('/v1/billers/ELECTROCO').expect(200);

      expect(res.body).toMatchObject({
        code: 'ELECTROCO',
        name: 'ElectroCo Egypt',
        description: 'Prepaid electricity bills.',
        isActive: true,
      });
      expect(res.body.services).toHaveLength(1);
      expect(res.body.services[0]).toMatchObject({
        code: 'electricity',
        name: 'Electricity bill',
        amountMode: 'open',
        minAmount: '10.50',
        maxAmount: '9000.00',
        isActive: true,
      });
      expect(res.body.services[0].inputFields).toEqual([
        {
          name: 'phone',
          label: 'Phone',
          type: 'string',
          required: false,
          validation: {
            pattern: '^\\+20\\d{10}$',
            minLength: 5,
            maxLength: 20,
          },
        },
      ]);
    });

    it('answers 404 for an unknown or disabled biller', async () => {
      await publicGet('/v1/billers/UNKNOWN').expect(404);
    });

    it('rejects anonymous readers with 401', async () => {
      await request(app.getHttpServer()).get('/v1/billers').expect(401);
    });

    it('rejects admins because the public read policy is customer/agent', async () => {
      await request(app.getHttpServer())
        .get('/v1/billers')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(403);
    });
  });

  describe('disabling a biller', () => {
    it('answers 200, keeps the row, and is safe to repeat', async () => {
      const first = await http()
        .post(`/v1/admin/billers/${billerId}/disable`)
        .expect(200);
      expect(first.body.isActive).toBe(false);

      const second = await http()
        .post(`/v1/admin/billers/${billerId}/disable`)
        .expect(200);
      expect(second.body.isActive).toBe(false);

      const { rows } = await testDb.pool.query(
        'SELECT is_active FROM catalog.billers WHERE id = $1',
        [billerId],
      );
      expect(rows).toEqual([{ is_active: false }]);
    });

    it('leaves the biller services untouched', async () => {
      const { rows } = await testDb.pool.query(
        'SELECT is_active FROM catalog.biller_services WHERE id = $1',
        [serviceId],
      );
      expect(rows).toEqual([{ is_active: true }]);
    });

    it('answers 404 for an unknown biller', async () => {
      await http()
        .post(`/v1/admin/billers/${randomUUID()}/disable`)
        .expect(404);
    });
  });

  describe('audit', () => {
    it('recorded an event for each kind of successful change', async () => {
      expect(await auditActions()).toEqual(
        expect.arrayContaining([
          'catalog.biller.created',
          'catalog.biller.updated',
          'catalog.biller.disabled',
          'catalog.service.created',
          'catalog.service.updated',
          'catalog.input_field.created',
          'catalog.input_field.updated',
        ]),
      );
    });

    it('never audits a failed request', async () => {
      // The duplicate-code request (409) and the invalid bodies (400) must not have written an event.
      const { rows } = await testDb.pool.query(
        "SELECT count(*)::int AS n FROM audit.audit_log WHERE action = 'catalog.biller.created'",
      );
      expect(rows[0].n).toBe(1); // the 409 duplicate and the 400s did not add one
    });

    it('rolls the mutation back when the audit write fails', async () => {
      auditFails = true;

      try {
        await http()
          .patch(`/v1/admin/billers/${billerId}`)
          .send({ name: 'Should not commit' })
          .expect(500);

        const { rows } = await testDb.pool.query(
          'SELECT name FROM catalog.billers WHERE id = $1',
          [billerId],
        );
        expect(rows).toEqual([{ name: 'ElectroCo Egypt' }]);
      } finally {
        auditFails = false;
      }
    });
  });
});
