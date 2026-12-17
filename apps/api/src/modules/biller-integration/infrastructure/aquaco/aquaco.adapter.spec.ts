import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Money } from '@repo/shared-kernel';
import { describeBillerAdapterContract } from '../../../../../test/contracts/biller-adapter.contract.js';
import { createAquaCoContractSubject } from '../../../../../test/contracts/aquaco-subject.js';
import {
  startAquaCoStub,
  type AquaCoStub,
} from '../../../../../test/contracts/aquaco-stub-server.js';
import { findClosedPort } from '../../../../../test/contracts/electroco-stub-server.js';
import {
  DATABASE_CONNECTION,
  DATABASE_POOL,
} from '../../../../database/index.js';
import type { BillerAdapterFactory } from '../../application/biller-adapter.factory.js';
import type { BillerPaymentRequest } from '../../application/biller-adapter.types.js';
import { BILLER_ADAPTER_FACTORY } from '../../application/ports/biller-adapter.port.js';
import { BillerIntegrationModule } from '../../biller-integration.module.js';
import { AquaCoAdapter } from './aquaco.adapter.js';

const TIMEOUT_MS = 500;
const STUB_DELAY_MS = 1500;

describeBillerAdapterContract(
  'AquaCoAdapter against the AquaCo SOAP stub',
  async () => {
    const stub = await startAquaCoStub({ delayMs: STUB_DELAY_MS });
    const deadPort = await findClosedPort();

    return createAquaCoContractSubject({
      baseUrl: stub.baseUrl,
      timeoutMs: TIMEOUT_MS,
      deadBaseUrl: `http://127.0.0.1:${deadPort}`,
      arrange: (scenario) => {
        stub.mode = scenario;
      },
      dispose: () => stub.close(),
    });
  },
  { liveInquiry: true, asyncPayments: false },
);

describe('AquaCoAdapter', () => {
  let stub: AquaCoStub;
  let adapter: AquaCoAdapter;
  let counter = 0;
  let referenceCounter = 0;

  const payRequest = (
    overrides: Partial<BillerPaymentRequest> = {},
  ): BillerPaymentRequest => {
    counter += 1;
    return {
      reference: `PL-AQUA-${counter}`,
      inputs: { accountNumber: 'WA-100245' },
      amount: new Money('100.00', 'EGP'),
      ...overrides,
    };
  };

  beforeEach(async () => {
    stub = await startAquaCoStub({ delayMs: STUB_DELAY_MS });
    adapter = new AquaCoAdapter({
      baseUrl: stub.baseUrl,
      timeoutMs: TIMEOUT_MS,
    });
  });

  afterEach(async () => {
    await stub.close();
  });

  it('sends namespaced SOAP/XML with escaped account and payment fields', async () => {
    await adapter.pay(
      payRequest({
        reference: 'PL<&-1',
        inputs: { accountNumber: 'WA<&-1' },
      }),
    );

    expect(stub.requests).toHaveLength(1);
    expect(stub.requests[0]).toMatchObject({
      method: 'POST',
      path: '/ws',
    });
    expect(stub.requests[0]?.contentType).toContain('text/xml');
    expect(stub.requests[0]?.body).toContain(
      '<PayBillRequest xmlns="urn:aquaco:billing:v1">',
    );
    expect(stub.requests[0]?.body).toContain(
      '<Reference>PL&lt;&amp;-1</Reference>',
    );
    expect(stub.requests[0]?.body).toContain(
      '<AccountNumber>WA&lt;&amp;-1</AccountNumber>',
    );
    expect(stub.requests[0]?.body).toContain('<Amount>100.00</Amount>');
  });

  it('parses the bill as exact EGP Money and preserves optional details', async () => {
    const result = await adapter.inquire({
      inputs: { accountNumber: 'WA-100245' },
    });

    expect(result).toMatchObject({
      status: 'FOUND',
      customerName: 'Aqua Customer 245',
      dueDate: '2026-12-20',
    });
    if (result.status !== 'FOUND') throw new Error('expected a bill');
    expect(result.amountDue.equals(new Money('120.50', 'EGP'))).toBe(true);
  });

  it.each([
    ['AQ-101', 'INVALID_ACCOUNT'],
    ['AQ-102', 'AMOUNT_NOT_ACCEPTED'],
    ['AQ-103', 'BILL_ALREADY_PAID'],
    ['AQ-106', 'ACCOUNT_SUSPENDED'],
  ] as const)(
    'maps AquaCo payment code %s to %s and keeps the validated raw code',
    async (resultCode, reasonCode) => {
      const accountNumber =
        resultCode === 'AQ-101'
          ? 'WA-000000'
          : resultCode === 'AQ-106'
            ? 'WA-100250'
            : 'WA-100245';
      const amount = resultCode === 'AQ-102' ? '120.51' : '100.00';
      const result = await adapter.pay(
        payRequest({
          reference: `PL-${resultCode}`,
          inputs: {
            accountNumber:
              resultCode === 'AQ-103' ? 'WA-100247' : accountNumber,
          },
          amount: new Money(amount, 'EGP'),
        }),
      );
      expect(result).toMatchObject({
        status: 'REFUSED',
        reasonCode,
        billerReasonCode: resultCode,
      });
    },
  );

  it('preserves known raw refusal codes when they map to a safe fallback', async () => {
    const reference = `PL-${referenceCounter++}`;
    const first = await adapter.pay(
      payRequest({
        reference,
        inputs: { accountNumber: 'WA-100245' },
        amount: new Money('100.00', 'EGP'),
      }),
    );
    expect(first.status).toBe('PAID');
    const conflicted = await adapter.pay(
      payRequest({
        reference,
        inputs: { accountNumber: 'WA-100245' },
        amount: new Money('50.00', 'EGP'),
      }),
    );
    expect(conflicted).toMatchObject({
      status: 'REFUSED',
      reasonCode: 'REJECTED_BY_BILLER',
      billerReasonCode: 'AQ-104',
    });

    stub.mode = 'REFUSE';
    const second = await adapter.pay(payRequest());
    expect(second).toMatchObject({
      status: 'REFUSED',
      reasonCode: 'REJECTED_BY_BILLER',
      billerReasonCode: 'AQ-199',
    });
  });

  it('returns PAID and finds that outcome through the status operation', async () => {
    const request = payRequest();
    const paid = await adapter.pay(request);

    expect(paid).toMatchObject({
      status: 'PAID',
      billerReference: 'AQ-000001',
    });
    expect(await adapter.queryStatus(request.reference)).toEqual(paid);
  });

  it('returns NOT_FOUND when AquaCo has no payment for the reference', async () => {
    expect(await adapter.queryStatus('PL-UNKNOWN')).toEqual({
      status: 'NOT_FOUND',
    });
  });

  it('returns TIMEOUT for malformed and server-error responses', async () => {
    stub.mode = 'GARBAGE_BODY';
    expect(await adapter.pay(payRequest())).toEqual({ status: 'TIMEOUT' });

    stub.mode = 'ENTITY_BODY';
    expect(await adapter.pay(payRequest())).toEqual({ status: 'TIMEOUT' });

    stub.mode = 'SERVER_ERROR';
    expect(await adapter.pay(payRequest())).toEqual({ status: 'TIMEOUT' });
  });

  it('rejects invalid account and money inputs before sending XML', async () => {
    await expect(adapter.pay(payRequest({ inputs: {} }))).rejects.toMatchObject(
      { code: 'BILLER_INPUT_MISSING' },
    );
    await expect(
      adapter.pay(payRequest({ amount: new Money('10.005', 'EGP') })),
    ).rejects.toMatchObject({ code: 'BILLER_AMOUNT_PRECISION' });
    await expect(
      adapter.pay(payRequest({ amount: new Money('10', 'USD') })),
    ).rejects.toMatchObject({ code: 'BILLER_CURRENCY_NOT_SUPPORTED' });
    expect(stub.requests).toHaveLength(0);
  });

  it('handles AquaCo responses delayed by 2 to 4 seconds', async () => {
    stub.mode = 'NO_ANSWER';
    stub.delayMs = 2400;
    const delayedAdapter = new AquaCoAdapter({
      baseUrl: stub.baseUrl,
      timeoutMs: 3000,
    });

    const startedAt = Date.now();
    const result = await delayedAdapter.inquire({
      inputs: { accountNumber: 'WA-100245' },
    });

    expect(result.status).toBe('FOUND');
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(2300);
    expect(Date.now() - startedAt).toBeLessThan(3000);
  });

  it('is registered by the shared biller adapter factory', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ TOPUPNET_CALLBACK_SECRET: 'test-secret' })],
        }),
        BillerIntegrationModule,
      ],
    })
      .overrideProvider(DATABASE_POOL)
      .useValue({
        ended: true,
        ending: false,
        end: async () => undefined,
      })
      .overrideProvider(DATABASE_CONNECTION)
      .useValue({})
      .compile();

    const factory = moduleRef.get<BillerAdapterFactory>(BILLER_ADAPTER_FACTORY);

    expect(factory.forCode('AQUACO')).toBeInstanceOf(AquaCoAdapter);
    await moduleRef.close();
    await moduleRef.close();
  });
});
