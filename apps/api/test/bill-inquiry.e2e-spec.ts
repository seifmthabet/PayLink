import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import { Money } from '@repo/shared-kernel';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { Role } from '../src/common/auth/roles.enum.js';
import { ExternalGatewayError } from '../src/common/errors/domain.error.js';
import {
  BILLER_ADAPTER_FACTORY,
  type BillerAdapter,
  type BillInquiryResult,
} from '../src/modules/biller-integration/index.js';
import {
  BILL_INQUIRY_RATE_LIMITER,
  DEFAULT_INQUIRY_RATE_LIMIT_MAX,
  type InquiryRateLimiter,
} from '../src/modules/bill-inquiry/index.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

function found(
  amount: string,
  extra: Partial<Extract<BillInquiryResult, { status: 'FOUND' }>> = {},
): BillInquiryResult {
  return {
    status: 'FOUND',
    amountDue: new Money(amount, 'EGP'),
    ...extra,
  };
}

describe('Bill inquiry (e2e)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let previousDatabaseUrl: string | undefined;
  let tokenService: TokenService;
  let billerIds: Record<string, string>;
  let adapterCalls: Array<{ billerCode: string; inputs: Record<string, string> }>;
  let initialCounts: Record<string, number>;

  const adapter = (
    code: string,
    inquire: (inputs: Readonly<Record<string, string>>) => Promise<BillInquiryResult> | BillInquiryResult,
  ): BillerAdapter => ({
    code,
    capabilities: { liveInquiry: true, asyncPayments: false },
    async inquire(request) {
      adapterCalls.push({ billerCode: code, inputs: { ...request.inputs } });
      return inquire(request.inputs);
    },
    async pay() {
      return { status: 'TIMEOUT' };
    },
    async queryStatus() {
      return { status: 'NOT_FOUND' };
    },
  });

  const adapters = new Map<string, BillerAdapter>([
    [
      'ELECTROCO',
      adapter('ELECTROCO', (inputs) => {
        switch (inputs.meterNumber) {
          case '10000001':
            return found('450.00', {
              billRef: 'ELC-1',
              customerName: 'Sensitive Customer',
              dueDate: '2026-12-31',
            });
          case '10000002':
            return found('1.00');
          case '10000003':
            return { status: 'NOT_FOUND' };
          case '10000004':
            return { status: 'UNAVAILABLE' };
          default:
            return { status: 'NOT_FOUND' };
        }
      }),
    ],
    [
      'AQUACO',
      adapter('AQUACO', () =>
        found('125.50', { billRef: 'AQ-1', customerName: 'Water Customer' }),
      ),
    ],
    [
      'MOBILECO',
      adapter('MOBILECO', (inputs) =>
        found(inputs.msisdn === '01000000002' ? '200.00' : '50.00'),
      ),
    ],
    [
      'WEBCO',
      adapter('WEBCO', (inputs) => {
        switch (inputs.accountNumber) {
          case '100001':
            return found('250.00');
          case '100002':
            return found('200.00');
          default:
            return found('150.00');
        }
      }),
    ],
    ['PROMOCO', adapter('PROMOCO', () => found('150.00'))],
    ['OPENCO', adapter('OPENCO', () => found('999.00'))],
    ['BATCHCO', adapter('BATCHCO', () => ({ status: 'NOT_SUPPORTED' }))],
  ]);

  const fakeFactory = {
    forCode(code: string): BillerAdapter {
      const selected = adapters.get(code);
      if (!selected) {
        throw new ExternalGatewayError(
          `No adapter is registered for biller "${code}"`,
          'BILLER_ADAPTER_NOT_REGISTERED',
          { code },
        );
      }
      return selected;
    },
  };

  const issueToken = async (
    id: string = `actor-${randomUUID()}`,
    role: Role = Role.Customer,
  ): Promise<{ id: string; token: string }> => {
    const token = (await tokenService.issue(id, { claims: { role } }))
      .accessToken;
    return { id, token };
  };

  const postInquiry = (
    body: unknown,
    token?: string,
  ): request.Test => {
    const call = request(app.getHttpServer()).post('/v1/payments/inquiries');
    return token === undefined
      ? call.send(body as object)
      : call.set('Authorization', `Bearer ${token}`).send(body as object);
  };

  const validInquiry = {
    billerCode: 'ELECTROCO',
    serviceCode: 'postpaid',
    customerInputs: { meterNumber: '10000001' },
  };

  const sideEffectCounts = async (): Promise<Record<string, number>> => {
    const { rows } = await testDb.pool.query(`
      SELECT
        (SELECT count(*) FROM payments.payment)::int AS payments,
        (SELECT count(*) FROM payments.payment_history)::int AS payment_history,
        (SELECT count(*) FROM wallet.wallets)::int AS wallets,
        (SELECT count(*) FROM wallet.ledger_transactions)::int AS ledger_transactions,
        (SELECT count(*) FROM wallet.ledger_entries)::int AS ledger_entries,
        (SELECT count(*) FROM messaging.outbox_messages)::int AS outbox_messages,
        (SELECT count(*) FROM fees.fee_policies)::int AS fee_policies,
        (SELECT count(*) FROM fees.fee_promotions)::int AS fee_promotions
    `);
    return rows[0] as Record<string, number>;
  };

  const createCatalogService = async (input: {
    billerCode: string;
    billerName: string;
    billerActive?: boolean;
    serviceCode: string;
    serviceName: string;
    category: 'ELECTRICITY' | 'WATER' | 'MOBILE' | 'INTERNET';
    minAmount: string;
    maxAmount: string;
    serviceActive?: boolean;
    amountMode?: 'fixed' | 'open';
    fieldName: string;
    fieldLabel: string;
    pattern: string;
  }): Promise<{ billerId: string; serviceId: string }> => {
    const biller = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.billers (code, name, protocol, is_active)
       VALUES ($1, $2, 'REST_JSON', $3)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [input.billerCode, input.billerName, input.billerActive ?? true],
    );
    const billerId = biller.rows[0].id;
    const service = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.biller_services
         (biller_id, code, name, category, amount_mode, min_amount, max_amount, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        billerId,
        input.serviceCode,
        input.serviceName,
        input.category,
        input.amountMode ?? 'fixed',
        input.minAmount,
        input.maxAmount,
        input.serviceActive ?? true,
      ],
    );
    const serviceId = service.rows[0].id;
    await testDb.pool.query(
      `INSERT INTO catalog.input_fields
         (service_id, name, label, validation_regex, is_required, is_active)
       VALUES ($1, $2, $3, $4, true, true)`,
      [serviceId, input.fieldName, input.fieldLabel, input.pattern],
    );
    return { billerId, serviceId };
  };

  beforeAll(async () => {
    previousDatabaseUrl = process.env.DATABASE_URL;
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });
    process.env.DATABASE_URL = testDb.connectionUri;

    billerIds = {};
    adapterCalls = [];

    billerIds.ELECTROCO = (
      await createCatalogService({
        billerCode: 'ELECTROCO',
        billerName: 'ElectroCo',
        serviceCode: 'postpaid',
        serviceName: 'Prepaid electricity',
        category: 'ELECTRICITY',
        minAmount: '5.00',
        maxAmount: '500.00',
        fieldName: 'meterNumber',
        fieldLabel: 'Meter number',
        pattern: '^\\d{8}$',
      })
    ).billerId;
    await createCatalogService({
      billerCode: 'ELECTROCO',
      billerName: 'ElectroCo',
      serviceCode: 'retired',
      serviceName: 'Retired tariff',
      category: 'ELECTRICITY',
      minAmount: '5.00',
      maxAmount: '500.00',
      serviceActive: false,
      fieldName: 'meterNumber',
      fieldLabel: 'Meter number',
      pattern: '^\\d{8}$',
    });

    billerIds.AQUACO = (
      await createCatalogService({
        billerCode: 'AQUACO',
        billerName: 'AquaCo',
        serviceCode: 'water_bill',
        serviceName: 'Water bill',
        category: 'WATER',
        minAmount: '5.00',
        maxAmount: '1000.00',
        fieldName: 'accountNumber',
        fieldLabel: 'Account number',
        pattern: '^\\d{6}$',
      })
    ).billerId;
    await createCatalogService({
      billerCode: 'MOBILECO',
      billerName: 'MobileCo',
      serviceCode: 'prepaid',
      serviceName: 'Mobile prepaid',
      category: 'MOBILE',
      minAmount: '10.00',
      maxAmount: '1000.00',
      fieldName: 'msisdn',
      fieldLabel: 'Mobile number',
      pattern: '^01\\d{9}$',
    });
    await createCatalogService({
      billerCode: 'WEBCO',
      billerName: 'WebCo',
      serviceCode: 'home',
      serviceName: 'Home internet',
      category: 'INTERNET',
      minAmount: '10.00',
      maxAmount: '1000.00',
      fieldName: 'accountNumber',
      fieldLabel: 'Account number',
      pattern: '^\\d{6}$',
    });
    await createCatalogService({
      billerCode: 'OPENCO',
      billerName: 'OpenCo',
      serviceCode: 'topup',
      serviceName: 'Mobile top-up',
      category: 'MOBILE',
      amountMode: 'open',
      minAmount: '10.00',
      maxAmount: '500.00',
      fieldName: 'msisdn',
      fieldLabel: 'Mobile number',
      pattern: '^01\\d{9}$',
    });
    billerIds.PROMOCO = (
      await createCatalogService({
        billerCode: 'PROMOCO',
        billerName: 'PromoCo',
        serviceCode: 'promo_bill',
        serviceName: 'Promotional bill',
        category: 'ELECTRICITY',
        minAmount: '5.00',
        maxAmount: '500.00',
        fieldName: 'meterNumber',
        fieldLabel: 'Meter number',
        pattern: '^\\d{8}$',
      })
    ).billerId;
    await testDb.pool.query(
      `INSERT INTO fees.fee_promotions
         (biller_id, start_date, end_date, is_active)
       VALUES ($1, now() - interval '1 day', now() + interval '1 day', true)`,
      [billerIds.PROMOCO],
    );
    await createCatalogService({
      billerCode: 'BATCHCO',
      billerName: 'BatchCo',
      serviceCode: 'batch_bill',
      serviceName: 'Batch bill',
      category: 'WATER',
      minAmount: '5.00',
      maxAmount: '1000.00',
      fieldName: 'accountNumber',
      fieldLabel: 'Account number',
      pattern: '^\\d{6}$',
    });
    await createCatalogService({
      billerCode: 'NOADAPTER',
      billerName: 'No Adapter Co',
      serviceCode: 'orphan_bill',
      serviceName: 'Orphan bill',
      category: 'WATER',
      minAmount: '5.00',
      maxAmount: '1000.00',
      fieldName: 'accountNumber',
      fieldLabel: 'Account number',
      pattern: '^\\d{6}$',
    });
    await createCatalogService({
      billerCode: 'DISABLEDCO',
      billerName: 'Disabled Co',
      billerActive: false,
      serviceCode: 'old_bill',
      serviceName: 'Old bill',
      category: 'WATER',
      minAmount: '5.00',
      maxAmount: '1000.00',
      fieldName: 'accountNumber',
      fieldLabel: 'Account number',
      pattern: '^\\d{6}$',
    });

    initialCounts = await sideEffectCounts();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(BILLER_ADAPTER_FACTORY)
      .useValue(fakeFactory)
      .compile();

    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
    await app.init();

    tokenService = app.get(TokenService);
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

  describe('authorization and request validation', () => {
    it('rejects anonymous and non-customer/agent roles', async () => {
      await postInquiry(validInquiry).expect(401);
      for (const role of [Role.Support, Role.Admin]) {
        const { token } = await issueToken(`blocked-${role}`, role);
        await postInquiry(validInquiry, token).expect(403);
      }
    });

    it('rejects malformed bodies with 422 before touching the catalog or biller', async () => {
      const { token } = await issueToken('malformed');
      const callCount = adapterCalls.length;

      await postInquiry(
        { billerCode: 'ELECTROCO', serviceCode: 'postpaid' },
        token,
      ).expect(422);
      await postInquiry(
        { ...validInquiry, extraField: true },
        token,
      ).expect(422);

      expect(adapterCalls).toHaveLength(callCount);
    });

    it('rejects invalid input fields with 422 details and never calls the biller', async () => {
      const { token } = await issueToken('invalid-input');
      const callCount = adapterCalls.length;

      const missing = await postInquiry(
        {
          billerCode: 'ELECTROCO',
          serviceCode: 'postpaid',
          customerInputs: {},
        },
        token,
      ).expect(422);
      expect(missing.body).toMatchObject({
        statusCode: 422,
        code: 'CATALOG_INVALID_INPUT_FIELDS',
        details: {
          violations: [
            expect.objectContaining({ field: 'meterNumber', code: 'REQUIRED' }),
          ],
        },
      });

      const unknown = await postInquiry(
        {
          billerCode: 'ELECTROCO',
          serviceCode: 'postpaid',
          customerInputs: { meterNumber: '10000001', extra: 'x' },
        },
        token,
      ).expect(422);
      expect(unknown.body).toMatchObject({
        code: 'CATALOG_INVALID_INPUT_FIELDS',
        details: {
          violations: [
            expect.objectContaining({ field: 'extra', code: 'UNKNOWN_FIELD' }),
          ],
        },
      });

      expect(adapterCalls).toHaveLength(callCount);
    });

    it('reports unknown and disabled biller/services with the same safe 404', async () => {
      const callCount = adapterCalls.length;
      const cases = [
        {
          billerCode: 'UNKNOWNCO',
          serviceCode: 'postpaid',
          customerInputs: { meterNumber: '10000001' },
        },
        {
          billerCode: 'ELECTROCO',
          serviceCode: 'retired',
          customerInputs: { meterNumber: '10000001' },
        },
        {
          billerCode: 'DISABLEDCO',
          serviceCode: 'old_bill',
          customerInputs: { accountNumber: '123456' },
        },
      ];

      for (const body of cases) {
        const { token } = await issueToken('unknown');
        const res = await postInquiry(body, token).expect(404);
        expect(res.body).toMatchObject({
          statusCode: 404,
          code: 'BILL_INQUIRY_SERVICE_UNAVAILABLE',
          message: 'The selected biller or service is unknown or unavailable.',
        });
      }
      expect(adapterCalls).toHaveLength(callCount);
    });
  });

  describe('successful inquiries and fee rules', () => {
    it('returns amount, fee, total, biller reference and a <=30s expiry without extra biller fields', async () => {
      const actor = await issueToken('customer-electricity');
      const before = Date.now();

      const res = await postInquiry(validInquiry, actor.token).expect(200);

      expect(res.body).toEqual({
        inquiryId: expect.stringMatching(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
        ),
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        amountMode: 'fixed',
        billerReference: 'ELC-1',
        billAmount: '450.00',
        serviceFee: '2.50',
        totalAmount: '452.50',
        currency: 'EGP',
        status: 'success',
        expiresAt: expect.any(String),
      });
      expect(res.body).not.toHaveProperty('customerName');
      expect(res.body).not.toHaveProperty('dueDate');
      expect(res.body).not.toHaveProperty('customerInputs');

      const expiry = Date.parse(res.body.expiresAt as string);
      expect(expiry).toBeGreaterThanOrEqual(before);
      expect(expiry).toBeLessThanOrEqual(before + 30_000 + 1_000);

      const { rows } = await testDb.pool.query(
        `SELECT action, entity_type, entity_id, actor_id, actor_type, details
         FROM audit.audit_log
         WHERE entity_id = $1`,
        [res.body.inquiryId],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        action: 'bill.inquiry.completed',
        entity_type: 'bill_inquiry',
        entity_id: res.body.inquiryId,
        actor_id: actor.id,
        actor_type: 'USER',
        details: {
          outcome: 'FOUND',
          billerCode: 'ELECTROCO',
          serviceCode: 'postpaid',
          billAmount: '450.00',
          serviceFee: '2.50',
          totalAmount: '452.50',
        },
      });
      expect(JSON.stringify(rows[0])).not.toContain('10000001');
      expect(JSON.stringify(rows[0])).not.toContain('Sensitive Customer');
      expect(JSON.stringify(rows[0])).not.toContain('2026-12-31');
    });

    it('does not enforce the catalog min/max on the biller amount', async () => {
      const { token } = await issueToken('below-min');

      const res = await postInquiry(
        {
          billerCode: 'ELECTROCO',
          serviceCode: 'postpaid',
          customerInputs: { meterNumber: '10000002' },
        },
        token,
      ).expect(200);

      expect(res.body).toMatchObject({
        billAmount: '1.00',
        serviceFee: '2.50',
        totalAmount: '3.50',
      });
      expect(res.body).not.toHaveProperty('billerReference');
    });

    it('applies the water fixed fee, mobile percentage with minimum, and internet tiers', async () => {
      const water = await issueToken('water');
      const waterRes = await postInquiry(
        {
          billerCode: 'AQUACO',
          serviceCode: 'water_bill',
          customerInputs: { accountNumber: '123456' },
        },
        water.token,
      ).expect(200);
      expect(waterRes.body).toMatchObject({
        billAmount: '125.50',
        serviceFee: '2.50',
        totalAmount: '128.00',
      });

      for (const [msisdn, amount, fee, total] of [
        ['01000000001', '50.00', '1.00', '51.00'],
        ['01000000002', '200.00', '3.00', '203.00'],
      ] as const) {
        const actor = await issueToken('mobile');
        const mobileRes = await postInquiry(
          {
            billerCode: 'MOBILECO',
            serviceCode: 'prepaid',
            customerInputs: { msisdn },
          },
          actor.token,
        ).expect(200);
        expect(mobileRes.body).toMatchObject({
          billAmount: amount,
          serviceFee: fee,
          totalAmount: total,
        });
      }

      for (const [accountNumber, amount, fee, total] of [
        ['100000', '150.00', '2.00', '152.00'],
        ['100002', '200.00', '2.00', '202.00'],
        ['100001', '250.00', '4.00', '254.00'],
      ] as const) {
        const actor = await issueToken('internet');
        const internetRes = await postInquiry(
          {
            billerCode: 'WEBCO',
            serviceCode: 'home',
            customerInputs: { accountNumber },
          },
          actor.token,
        ).expect(200);
        expect(internetRes.body).toMatchObject({
          billAmount: amount,
          serviceFee: fee,
          totalAmount: total,
        });
      }
    });

    it('quotes open-amount services from the customer amount without calling the biller inquiry', async () => {
      const actor = await issueToken('customer-open');
      const callCount = adapterCalls.length;

      for (const [amount, fee, total] of [
        ['50.00', '1.00', '51.00'],
        ['199.99', '3.00', '202.99'],
        ['200.00', '3.00', '203.00'],
      ] as const) {
        const res = await postInquiry(
          {
            billerCode: 'OPENCO',
            serviceCode: 'topup',
            customerInputs: { msisdn: '01012345678' },
            amount,
          },
          actor.token,
        ).expect(200);
        expect(res.body).toMatchObject({
          amountMode: 'open',
          billAmount: amount,
          serviceFee: fee,
          totalAmount: total,
        });
        expect(res.body).not.toHaveProperty('billerReference');
      }
      expect(adapterCalls).toHaveLength(callCount);
    });

    it('rejects a missing amount on open services and an amount on fixed services', async () => {
      const actor = await issueToken('amount-policy');
      const missing = await postInquiry(
        {
          billerCode: 'OPENCO',
          serviceCode: 'topup',
          customerInputs: { msisdn: '01012345678' },
        },
        actor.token,
      ).expect(422);
      expect(missing.body).toMatchObject({
        statusCode: 422,
        code: 'BILL_INQUIRY_AMOUNT_REQUIRED',
      });

      const outOfRange = await postInquiry(
        {
          billerCode: 'OPENCO',
          serviceCode: 'topup',
          customerInputs: { msisdn: '01012345678' },
          amount: '9.99',
        },
        actor.token,
      ).expect(422);
      expect(outOfRange.body).toMatchObject({
        statusCode: 422,
        code: 'BILL_INQUIRY_AMOUNT_OUT_OF_RANGE',
      });

      const fixedWithAmount = await postInquiry(
        { ...validInquiry, amount: '100.00' },
        actor.token,
      ).expect(422);
      expect(fixedWithAmount.body).toMatchObject({
        statusCode: 422,
        code: 'BILL_INQUIRY_AMOUNT_NOT_ALLOWED',
      });
    });

    it('uses a zero fee when an active promotion applies and audits the agent actor', async () => {
      const agent = await issueToken('agent-inquiry', Role.Agent);

      const res = await postInquiry(
        {
          billerCode: 'PROMOCO',
          serviceCode: 'promo_bill',
          customerInputs: { meterNumber: '10000001' },
        },
        agent.token,
      ).expect(200);

      expect(res.body).toMatchObject({
        billAmount: '150.00',
        serviceFee: '0.00',
        totalAmount: '150.00',
      });

      const { rows } = await testDb.pool.query(
        `SELECT actor_id, actor_type, details FROM audit.audit_log WHERE entity_id = $1`,
        [res.body.inquiryId],
      );
      expect(rows).toEqual([
        {
          actor_id: agent.id,
          actor_type: 'USER',
          details: expect.objectContaining({
            outcome: 'FOUND',
            promotionApplied: true,
          }),
        },
      ]);
    });
  });

  describe('biller and gateway error branches', () => {
    it('returns 404 when the biller reports no bill and audits the failure', async () => {
      const actor = await issueToken('no-bill');
      const callCount = adapterCalls.length;

      const res = await postInquiry(
        {
          billerCode: 'ELECTROCO',
          serviceCode: 'postpaid',
          customerInputs: { meterNumber: '10000003' },
        },
        actor.token,
      ).expect(404);

      expect(adapterCalls).toHaveLength(callCount + 1);
      expect(res.body).toMatchObject({
        statusCode: 404,
        code: 'BILL_INQUIRY_BILL_NOT_FOUND',
        message: 'No bill was found for the supplied details.',
      });

      const { rows } = await testDb.pool.query(
        `SELECT actor_id, details FROM audit.audit_log WHERE entity_id = $1`,
        [
          (
            await testDb.pool.query(
              `SELECT entity_id FROM audit.audit_log
               WHERE action = 'bill.inquiry.failed' AND actor_id = $1`,
              [actor.id],
            )
          ).rows[0].entity_id,
        ],
      );
      expect(rows[0]).toMatchObject({
        actor_id: actor.id,
        details: expect.objectContaining({
          outcome: 'FAILED',
          billerCode: 'ELECTROCO',
          serviceCode: 'postpaid',
          errorCode: 'BILL_INQUIRY_BILL_NOT_FOUND',
        }),
      });
    });

    it('returns 422 when the biller does not support live inquiry', async () => {
      const { token } = await issueToken('unsupported');

      const res = await postInquiry(
        {
          billerCode: 'BATCHCO',
          serviceCode: 'batch_bill',
          customerInputs: { accountNumber: '123456' },
        },
        token,
      ).expect(422);

      expect(res.body).toMatchObject({
        statusCode: 422,
        code: 'BILL_INQUIRY_NOT_SUPPORTED',
        message: 'This biller does not support bill inquiry.',
      });
    });

    it('returns 502 for unavailable billers and missing adapter registrations', async () => {
      const unavailable = await issueToken('unavailable');
      const unavailableRes = await postInquiry(
        {
          billerCode: 'ELECTROCO',
          serviceCode: 'postpaid',
          customerInputs: { meterNumber: '10000004' },
        },
        unavailable.token,
      ).expect(502);
      expect(unavailableRes.body).toMatchObject({
        statusCode: 502,
        code: 'BILL_INQUIRY_BILLER_UNAVAILABLE',
        message: 'The biller is temporarily unavailable. Please try again later.',
      });

      const orphan = await issueToken('orphan');
      const orphanRes = await postInquiry(
        {
          billerCode: 'NOADAPTER',
          serviceCode: 'orphan_bill',
          customerInputs: { accountNumber: '123456' },
        },
        orphan.token,
      ).expect(502);
      expect(orphanRes.body).toMatchObject({
        statusCode: 502,
        code: 'BILL_INQUIRY_BILLER_UNAVAILABLE',
        message: 'The biller is temporarily unavailable. Please try again later.',
      });
      expect(JSON.stringify(orphanRes.body)).not.toContain(
        'No adapter is registered',
      );
    });
  });

  describe('rate limiting and statelessness', () => {
    it('returns 429 when the actor exceeds the inquiry rate limit without calling the biller', async () => {
      const actorId = 'rate-limited-actor';
      const { token } = await issueToken(actorId);
      const limiter = app.get<InquiryRateLimiter>(BILL_INQUIRY_RATE_LIMITER);
      for (let count = 0; count < DEFAULT_INQUIRY_RATE_LIMIT_MAX; count += 1) {
        limiter.consume(actorId);
      }
      const callCount = adapterCalls.length;

      const res = await postInquiry(validInquiry, token).expect(429);

      expect(res.body).toMatchObject({
        statusCode: 429,
        code: 'BILL_INQUIRY_RATE_LIMITED',
        message: 'Too many bill inquiries. Please try again later.',
        details: {
          limit: DEFAULT_INQUIRY_RATE_LIMIT_MAX,
          windowSeconds: 60,
          retryAfterSeconds: expect.any(Number),
        },
      });
      expect(adapterCalls).toHaveLength(callCount);
    });

    it('never creates payments, wallet holds, ledger entries or outbox messages', async () => {
      expect(await sideEffectCounts()).toEqual(initialCounts);
      const { rows } = await testDb.pool.query(
        `SELECT count(*)::int AS count FROM audit.audit_log WHERE entity_type = 'bill_inquiry'`,
      );
      expect(rows[0].count).toBeGreaterThan(0);
    });
  });
});
