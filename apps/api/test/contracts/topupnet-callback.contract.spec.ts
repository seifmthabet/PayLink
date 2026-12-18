import { createHmac } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { PaymentOutcomeResult } from '@repo/contracts';
import type { Clock } from '@repo/shared-kernel';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { GlobalExceptionFilter } from '../../src/common/filters/global-exception.filter.js';
import type { CatalogQueryPort } from '../../src/modules/biller-catalog/index.js';
import { TopUpNetCallbackController } from '../../src/modules/biller-integration/api/topupnet-callback.controller.js';
import { BILLER_CALLBACK_PROTOCOL } from '../../src/modules/biller-integration/application/biller-callback.port.js';
import { TopUpNetCallbackProtocol } from '../../src/modules/biller-integration/infrastructure/topupnet/topupnet-callback.js';
import {
  ApplyBillerCallbackService,
  type BillerOutcomeHandler,
  type PaymentCoreView,
  type PaymentQueryPort,
} from '../../src/modules/payments/index.js';

const SECRET = 'test-secret-topupnet-callback';
const FIXED_NOW = '2026-12-12T10:05:00.000Z';

const basePayment: PaymentCoreView = {
  id: 'payment-contract-1',
  reference: 'PL-CONTRACT-1',
  customerId: 'customer-1',
  billerId: 'biller-topupnet',
  agentId: null,
  agentWalletId: null,
  billAccountRef: '01000000001',
  billerReference: null,
  amount: '25.00',
  fee: '1.00',
  commission: '0.00',
  total: '26.00',
  status: 'SENT_TO_BILLER',
  failureReason: null,
  failureCode: null,
  createdAt: new Date('2026-12-12T10:00:00.000Z'),
  updatedAt: new Date('2026-12-12T10:00:00.000Z'),
  history: [],
};

const baseBody = {
  event: 'topup.completed',
  topup_id: 'TN-CONTRACT-1',
  reference: 'PL-CONTRACT-1',
  status: 'SUCCESS',
  amount: '25.00',
  timestamp: '2026-12-12T10:00:00.000Z',
};

function sign(raw: string, secret = SECRET): string {
  return `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
}

describe('TopUpNet inbound callback HTTP contract', () => {
  let app: INestApplication<App>;
  let findByReference: ReturnType<typeof vi.fn<PaymentQueryPort['findByReference']>>;
  let findBillerById: ReturnType<typeof vi.fn<CatalogQueryPort['findBillerById']>>;
  let applyBillerCallback: ReturnType<
    typeof vi.fn<BillerOutcomeHandler['applyBillerCallback']>
  >;

  beforeAll(async () => {
    findByReference = vi.fn();
    findBillerById = vi.fn();
    applyBillerCallback = vi.fn();

    const clock: Clock = { now: () => new Date(FIXED_NOW) };
    const payments: PaymentQueryPort = {
      findByReference,
      list: vi.fn(),
    };
    const catalog: CatalogQueryPort = {
      listActiveBillers: vi.fn(),
      findActiveBillerByCode: vi.fn(),
      findBillerById,
      findBillerByCode: vi.fn(),
      findActivePayableService: vi.fn(),
      findActivePayableServiceByCode: vi.fn(),
    };
    const outcomes: Pick<BillerOutcomeHandler, 'applyBillerCallback'> = {
      applyBillerCallback,
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [TopUpNetCallbackController],
      providers: [
        { provide: APP_FILTER, useClass: GlobalExceptionFilter },
        {
          provide: BILLER_CALLBACK_PROTOCOL,
          useValue: new TopUpNetCallbackProtocol(
            { callbackSecret: SECRET, callbackMaxAgeMs: 86_400_000 },
            clock,
          ),
        },
        {
          provide: ApplyBillerCallbackService,
          useValue: new ApplyBillerCallbackService(payments, catalog, outcomes),
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    findByReference.mockReset().mockResolvedValue(basePayment);
    findBillerById.mockReset().mockResolvedValue({
      id: 'biller-topupnet',
      code: 'TOPUPNET',
      name: 'TopUpNet',
      isActive: true,
    });
    applyBillerCallback.mockReset().mockResolvedValue({
      paymentId: basePayment.id,
      reference: basePayment.reference,
      outcomeStatus: 'COMPLETED',
      disposition: 'APPLIED',
      reason: 'COMPLETED',
    } satisfies PaymentOutcomeResult);
  });

  function postSigned(payload: unknown, signatureOverride?: string) {
    const raw = JSON.stringify(payload);
    const sig = signatureOverride ?? sign(raw);
    return request(app.getHttpServer())
      .post('/v1/callbacks/topupnet')
      .set('content-type', 'application/json')
      .set('x-topupnet-signature', sig)
      .send(raw);
  }

  it('acknowledges an applied COMPLETED callback with 200', async () => {
    const res = await postSigned(baseBody).expect(200);
    expect(res.body).toEqual({
      applied: true,
      duplicate: false,
      reason: 'COMPLETED',
    });
  });

  it('acknowledges an applied FAILED callback (REFUNDED) with 200', async () => {
    applyBillerCallback.mockResolvedValue({
      paymentId: basePayment.id,
      reference: basePayment.reference,
      outcomeStatus: 'FAILED',
      disposition: 'APPLIED',
      reason: 'REFUNDED',
    });

    const res = await postSigned({
      ...baseBody,
      status: 'FAILED',
      failure_code: 'OPERATOR_REJECTED',
    }).expect(200);

    expect(res.body).toEqual({
      applied: true,
      duplicate: false,
      reason: 'REFUNDED',
    });
  });

  it('acknowledges DUPLICATE and FINAL_STATE dispositions with 200', async () => {
    applyBillerCallback.mockResolvedValueOnce({
      paymentId: basePayment.id,
      reference: basePayment.reference,
      outcomeStatus: 'COMPLETED',
      disposition: 'IGNORED',
      reason: 'DUPLICATE',
    });

    const dup = await postSigned(baseBody).expect(200);
    expect(dup.body).toEqual({
      applied: false,
      duplicate: true,
      reason: 'DUPLICATE',
    });

    applyBillerCallback.mockResolvedValueOnce({
      paymentId: basePayment.id,
      reference: basePayment.reference,
      outcomeStatus: 'FAILED',
      disposition: 'IGNORED',
      reason: 'FINAL_STATE',
    });

    const finalState = await postSigned({
      ...baseBody,
      status: 'FAILED',
    }).expect(200);
    expect(finalState.body).toEqual({
      applied: false,
      duplicate: false,
      reason: 'FINAL_STATE',
    });
  });

  it.each(['SETTLEMENT_CONFLICT', 'VERSION_CONFLICT'] as const)(
    'returns 409 on %s so TopUpNet retries',
    async (reason) => {
      applyBillerCallback.mockResolvedValue({
        paymentId: basePayment.id,
        reference: basePayment.reference,
        outcomeStatus: 'COMPLETED',
        disposition: 'REJECTED',
        reason,
      });

      const res = await postSigned(baseBody).expect(409);
      expect(res.body).toMatchObject({ statusCode: 409, code: reason });
    },
  );

  it('returns 422 on ILLEGAL_TRANSITION or amount mismatch', async () => {
    applyBillerCallback.mockResolvedValueOnce({
      paymentId: basePayment.id,
      reference: basePayment.reference,
      outcomeStatus: 'COMPLETED',
      disposition: 'REJECTED',
      reason: 'ILLEGAL_TRANSITION',
    });
    await postSigned(baseBody).expect(422);

    await postSigned({ ...baseBody, amount: '99.00' }).expect(422);
  });

  it('returns 404 when the reference is unknown or belongs to another biller', async () => {
    findByReference.mockResolvedValueOnce(null);
    await postSigned(baseBody).expect(404);

    findBillerById.mockResolvedValueOnce({
      id: 'biller-other',
      code: 'OTHERCO',
      name: 'OtherCo',
      isActive: true,
    });
    await postSigned(baseBody).expect(404);
  });

  it('returns 401 when the signature is missing, invalid, or signed with another secret', async () => {
    const raw = JSON.stringify(baseBody);
    await request(app.getHttpServer())
      .post('/v1/callbacks/topupnet')
      .set('content-type', 'application/json')
      .send(raw)
      .expect(401);

    await postSigned(baseBody, 'sha256=bad').expect(401);
    await postSigned(baseBody, sign(raw, 'wrong-secret')).expect(401);
  });

  it('returns 400 for malformed payloads or stale timestamps outside the replay window', async () => {
    await postSigned({ ...baseBody, status: 'PENDING' }).expect(400);
    await postSigned({
      ...baseBody,
      timestamp: '2026-12-10T10:00:00.000Z',
    }).expect(400);
  });
});
