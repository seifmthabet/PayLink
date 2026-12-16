import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { Role } from './../src/common/auth/roles.enum.js';
import {
  DomainValidationError,
  EntityNotFoundError,
} from './../src/common/errors/domain.error.js';
import {
  CATALOG_INPUT_VALIDATION_PORT,
  type CatalogInputValidationPort,
} from './../src/modules/biller-catalog/index.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

/**
 * P2-19: what customers can see in the catalog, and the check of the input
 * fields they submit. Runs against a real PostgreSQL with the real migrations.
 * The tests run in order and share the data created in beforeAll.
 */
describe('Catalog visibility and input validation (e2e)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let previousDatabaseUrl: string | undefined;
  let adminToken: string;
  let customerToken: string;
  let validator: CatalogInputValidationPort;

  let waterBillerId: string;
  let waterServiceId: string;
  let oldServiceId: string;
  let phoneFieldId: string;
  let sleepBillerId: string;
  let sleepServiceId: string;

  const admin = () => {
    const server = request(app.getHttpServer());
    const auth = { Authorization: `Bearer ${adminToken}` };
    return {
      post: (url: string) => server.post(url).set(auth),
      patch: (url: string) => server.patch(url).set(auth),
    };
  };

  const customerGet = (url: string) =>
    request(app.getHttpServer())
      .get(url)
      .set('Authorization', `Bearer ${customerToken}`);

  const violationsOf = async (
    serviceId: string,
    submitted: unknown,
  ): Promise<string[]> => {
    const error = await validator
      .validateInputs(serviceId, submitted)
      .then(() => undefined)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(DomainValidationError);
    const { violations } = (
      error as DomainValidationError & {
        details: { violations: { field: string; code: string }[] };
      }
    ).details;
    return violations.map((v) => `${v.field}:${v.code}`);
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
    adminToken = (
      await tokens.issue('admin-p2-19', { claims: { role: Role.Admin } })
    ).accessToken;
    customerToken = (
      await tokens.issue('customer-p2-19', { claims: { role: Role.Customer } })
    ).accessToken;

    validator = app.get<CatalogInputValidationPort>(
      CATALOG_INPUT_VALIDATION_PORT,
    );

    // WATERCO: one service with a required and an optional field, one spare service.
    const water = await admin()
      .post('/v1/admin/billers')
      .send({ code: 'WATERCO', name: 'WaterCo', protocol: 'SOAP_XML' })
      .expect(201);
    waterBillerId = water.body.id;

    const waterService = await admin()
      .post(`/v1/admin/billers/${waterBillerId}/services`)
      .send({
        code: 'water_bill',
        name: 'Water bill',
        category: 'WATER',
        minAmount: '5',
        maxAmount: '10000',
        inputFields: [
          {
            name: 'accountNumber',
            label: 'Account number',
            validationRegex: '^\\d{6,10}$',
          },
          {
            name: 'phone',
            label: 'Phone',
            validationRegex: '^\\+[1-9]\\d{7,14}$',
            isRequired: false,
          },
        ],
      })
      .expect(201);
    waterServiceId = waterService.body.id;
    phoneFieldId = waterService.body.inputFields.find(
      (field: { name: string }) => field.name === 'phone',
    ).id;

    const oldService = await admin()
      .post(`/v1/admin/billers/${waterBillerId}/services`)
      .send({
        code: 'old_tariff',
        name: 'Old tariff',
        category: 'WATER',
        minAmount: '5',
        maxAmount: '100',
      })
      .expect(201);
    oldServiceId = oldService.body.id;

    // SLEEPCO: used to prove a disabled biller disappears.
    const sleep = await admin()
      .post('/v1/admin/billers')
      .send({ code: 'SLEEPCO', name: 'SleepCo', protocol: 'REST_JSON' })
      .expect(201);
    sleepBillerId = sleep.body.id;

    const sleepService = await admin()
      .post(`/v1/admin/billers/${sleepBillerId}/services`)
      .send({
        code: 'sleepy_bill',
        name: 'Sleepy bill',
        category: 'ELECTRICITY',
        minAmount: '5',
        maxAmount: '500',
        inputFields: [
          {
            name: 'meterNumber',
            label: 'Meter number',
            validationRegex: '^\\d{8,12}$',
          },
        ],
      })
      .expect(201);
    sleepServiceId = sleepService.body.id;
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

  describe('what customers see', () => {
    it('lists active billers and shows each field with its pattern', async () => {
      const list = await customerGet('/v1/billers').expect(200);
      expect(list.body.data.map((b: { code: string }) => b.code)).toEqual(
        expect.arrayContaining(['WATERCO', 'SLEEPCO']),
      );

      const detail = await customerGet('/v1/billers/WATERCO').expect(200);
      const water = detail.body.services.find(
        (s: { name: string }) => s.name === 'Water bill',
      );
      expect(water.minAmount).toBe('5.00');
      expect(water.inputFields).toEqual([
        {
          name: 'accountNumber',
          label: 'Account number',
          type: 'string',
          required: true,
          validation: { pattern: '^\\d{6,10}$' },
        },
        {
          name: 'phone',
          label: 'Phone',
          type: 'string',
          required: false,
          validation: { pattern: '^\\+[1-9]\\d{7,14}$' },
        },
      ]);
    });
  });

  describe('validating submitted input fields', () => {
    it('accepts valid inputs and returns the payable service', async () => {
      const service = await validator.validateInputs(waterServiceId, {
        accountNumber: '123456',
      });

      expect(service).toMatchObject({
        serviceId: waterServiceId,
        serviceCode: 'water_bill',
        serviceName: 'Water bill',
        category: 'WATER',
        minAmount: '5.00',
        maxAmount: '10000.00',
        billerCode: 'WATERCO',
        billerName: 'WaterCo',
      });
      expect(service.inputFields.map((f) => f.name)).toEqual([
        'accountNumber',
        'phone',
      ]);
    });

    it('resolves and validates a service by biller and service code', async () => {
      const service = await validator.validateInputsByCode(
        'WATERCO',
        'water_bill',
        { accountNumber: '123456' },
      );

      expect(service).toMatchObject({
        serviceId: waterServiceId,
        serviceCode: 'water_bill',
        billerCode: 'WATERCO',
      });
      await expect(
        validator.validateInputsByCode('WATERCO', 'missing', {}),
      ).rejects.toBeInstanceOf(EntityNotFoundError);
      await expect(
        validator.validateInputsByCode('UNKNOWN', 'water_bill', {}),
      ).rejects.toBeInstanceOf(EntityNotFoundError);
    });

    it('accepts the optional field when it is valid', async () => {
      await expect(
        validator.validateInputs(waterServiceId, {
          accountNumber: '1234567890',
          phone: '+201001234567',
        }),
      ).resolves.toBeDefined();
    });

    it('rejects a missing required field', async () => {
      expect(await violationsOf(waterServiceId, {})).toEqual([
        'accountNumber:REQUIRED',
      ]);
    });

    it('rejects a value that does not match the stored pattern', async () => {
      expect(
        await violationsOf(waterServiceId, { accountNumber: '12ab' }),
      ).toEqual(['accountNumber:INVALID_FORMAT']);
      expect(
        await violationsOf(waterServiceId, {
          accountNumber: '123456',
          phone: '01001234567',
        }),
      ).toEqual(['phone:INVALID_FORMAT']);
    });

    it('rejects a field the service does not define', async () => {
      expect(
        await violationsOf(waterServiceId, {
          accountNumber: '123456',
          meterNumber: '12345678',
        }),
      ).toEqual(['meterNumber:UNKNOWN_FIELD']);
    });

    it('answers not found for an unknown or malformed service id', async () => {
      await expect(
        validator.validateInputs('3f2b9c1e-5a4d-4e6f-8b7a-1c2d3e4f5a6b', {}),
      ).rejects.toBeInstanceOf(EntityNotFoundError);
      await expect(
        validator.validateInputs('not-a-uuid', {}),
      ).rejects.toBeInstanceOf(EntityNotFoundError);
    });
  });

  describe('disabled things are hidden', () => {
    it('hides a disabled input field and stops validating against it', async () => {
      await admin()
        .patch(`/v1/admin/input-fields/${phoneFieldId}`)
        .send({ isActive: false })
        .expect(200);

      const detail = await customerGet('/v1/billers/WATERCO').expect(200);
      const water = detail.body.services.find(
        (s: { name: string }) => s.name === 'Water bill',
      );
      expect(water.inputFields.map((f: { name: string }) => f.name)).toEqual([
        'accountNumber',
      ]);

      // The disabled field is now unknown, so sending it is rejected.
      expect(
        await violationsOf(waterServiceId, {
          accountNumber: '123456',
          phone: '+201001234567',
        }),
      ).toEqual(['phone:UNKNOWN_FIELD']);
    });

    it('hides a disabled service from the biller and from payments', async () => {
      await admin()
        .patch(`/v1/admin/services/${oldServiceId}`)
        .send({ isActive: false })
        .expect(200);

      const detail = await customerGet('/v1/billers/WATERCO').expect(200);
      expect(detail.body.services.map((s: { name: string }) => s.name)).toEqual(
        ['Water bill'],
      );
      await expect(
        validator.validateInputs(oldServiceId, {}),
      ).rejects.toBeInstanceOf(EntityNotFoundError);
    });

    it('hides a disabled biller from the list, the detail and payments', async () => {
      await admin()
        .post(`/v1/admin/billers/${sleepBillerId}/disable`)
        .expect(200);

      const list = await customerGet('/v1/billers').expect(200);
      expect(list.body.data.map((b: { code: string }) => b.code)).not.toContain(
        'SLEEPCO',
      );
      await customerGet('/v1/billers/SLEEPCO').expect(404);

      // Its service is still flagged active, but new payments are blocked anyway.
      const { rows } = await testDb.pool.query(
        'SELECT is_active FROM catalog.biller_services WHERE id = $1',
        [sleepServiceId],
      );
      expect(rows).toEqual([{ is_active: true }]);
      await expect(
        validator.validateInputs(sleepServiceId, { meterNumber: '12345678' }),
      ).rejects.toBeInstanceOf(EntityNotFoundError);
    });

    it('hides a disabled service and disabled biller from code-based lookups', async () => {
      await expect(
        validator.validateInputsByCode('WATERCO', 'old_tariff', {}),
      ).rejects.toBeInstanceOf(EntityNotFoundError);
      await expect(
        validator.validateInputsByCode('SLEEPCO', 'sleepy_bill', {
          meterNumber: '12345678',
        }),
      ).rejects.toBeInstanceOf(EntityNotFoundError);
    });

    it('brings everything back when the biller is enabled again (nothing was deleted)', async () => {
      await admin()
        .patch(`/v1/admin/billers/${sleepBillerId}`)
        .send({ isActive: true })
        .expect(200);

      await customerGet('/v1/billers/SLEEPCO').expect(200);
      await expect(
        validator.validateInputs(sleepServiceId, { meterNumber: '12345678' }),
      ).resolves.toMatchObject({ billerCode: 'SLEEPCO' });
    });
  });
});
