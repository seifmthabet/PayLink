import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  DATABASE_CONNECTION,
  DATABASE_POOL,
} from '../../../../database/index.js';
import { Money } from '@repo/shared-kernel';
import { describeBillerAdapterContract } from '../../../../../test/contracts/biller-adapter.contract.js';
import {
  findClosedPort,
  startElectroCoStub,
  type ElectroCoStub,
} from '../../../../../test/contracts/electroco-stub-server.js';
import { createElectroCoContractSubject } from '../../../../../test/contracts/electroco-subject.js';
import { DomainValidationError } from '../../../../common/errors/domain.error.js';
import type { BillerAdapterFactory } from '../../application/biller-adapter.factory.js';
import type { BillerPaymentRequest } from '../../application/biller-adapter.types.js';
import { BILLER_ADAPTER_FACTORY } from '../../application/ports/biller-adapter.port.js';
import { BillerIntegrationModule } from '../../biller-integration.module.js';
import { ElectroCoV1Adapter } from './electroco-v1.adapter.js';

/** Short, so the timeout checks stay fast. The real default is 10 seconds. */
const TIMEOUT_MS = 500;
/** How long the stub keeps a "slow" request before answering. Longer than the timeout. */
const STUB_DELAY_MS = 1500;

// The shared contract every biller adapter must pass, run against ElectroCo v1.
describeBillerAdapterContract(
  'ElectroCoV1Adapter against the ElectroCo v1 stub',
  async () => {
    const stub = await startElectroCoStub({ delayMs: STUB_DELAY_MS });
    const deadPort = await findClosedPort();

    return createElectroCoContractSubject({
      baseUrl: stub.baseUrl,
      timeoutMs: TIMEOUT_MS,
      deadBaseUrl: `http://127.0.0.1:${deadPort}`,
      arrange: (scenario) => {
        stub.mode = scenario;
      },
      dispose: async () => {
        await stub.waitForIdle();
        await stub.close();
      },
    });
  },
  { liveInquiry: true, asyncPayments: false },
);

describe('ElectroCoV1Adapter', () => {
  let stub: ElectroCoStub;
  let adapter: ElectroCoV1Adapter;
  let counter = 0;

  const payRequest = (
    overrides: Partial<BillerPaymentRequest> = {},
  ): BillerPaymentRequest => {
    counter += 1;
    return {
      reference: `PL-ELECTRO-${counter}`,
      inputs: { meterNumber: '12345678' },
      amount: new Money('200.00', 'EGP'),
      ...overrides,
    };
  };

  beforeEach(async () => {
    stub = await startElectroCoStub({ delayMs: STUB_DELAY_MS });
    adapter = new ElectroCoV1Adapter({
      baseUrl: stub.baseUrl,
      timeoutMs: TIMEOUT_MS,
    });
  });

  afterEach(async () => {
    await stub.waitForIdle();
    await stub.close();
  });

  describe('identity', () => {
    it('serves the ELECTROCO biller with a live inquiry and immediate payments', () => {
      expect(adapter.code).toBe('ELECTROCO');
      expect(adapter.capabilities).toEqual({
        liveInquiry: true,
        asyncPayments: false,
      });
    });
  });

  describe('what it sends', () => {
    it('asks for a bill with a GET on the meter number', async () => {
      await adapter.inquire({ inputs: { meterNumber: '12345678' } });

      expect(stub.requests).toHaveLength(1);
      expect(stub.requests[0]).toMatchObject({
        method: 'GET',
        path: '/v1/bills?meter=12345678',
      });
    });

    it('sends a payment as JSON: reference, meter number and the amount as a decimal string', async () => {
      const request = payRequest({ reference: 'PL-WIRE-1' });

      await adapter.pay(request);

      expect(stub.requests).toHaveLength(1);
      expect(stub.requests[0]).toMatchObject({
        method: 'POST',
        path: '/v1/payments',
      });
      expect(stub.requests[0]?.headers['content-type']).toContain(
        'application/json',
      );
      expect(stub.requests[0]?.body).toEqual({
        reference: 'PL-WIRE-1',
        meterNumber: '12345678',
        amount: '200.00',
      });
    });

    it.each([
      ['5', '5.00'],
      ['200.5', '200.50'],
      ['1000', '1000.00'],
      ['0.1', '0.10'],
    ])('writes %s EGP as "%s"', async (amount, onTheWire) => {
      await adapter.pay(payRequest({ amount: new Money(amount, 'EGP') }));

      expect(stub.requests[0]?.body).toMatchObject({ amount: onTheWire });
    });

    it('encodes the meter number in the path', async () => {
      const result = await adapter.inquire({
        inputs: { meterNumber: 'a/b c' },
      });

      expect(stub.requests[0]?.path).toBe('/v1/bills?meter=a%2Fb%20c');
      expect(result).toEqual({ status: 'NOT_FOUND' });
    });

    it('copes with a trailing slash in the configured base URL', async () => {
      const withSlash = new ElectroCoV1Adapter({
        baseUrl: `${stub.baseUrl}/`,
        timeoutMs: TIMEOUT_MS,
      });

      await withSlash.inquire({ inputs: { meterNumber: '12345678' } });

      expect(stub.requests[0]?.path).toBe('/v1/bills?meter=12345678');
    });
  });

  describe('money stays exact', () => {
    it('reads the amount due as an exact Money value in EGP', async () => {
      const result = await adapter.inquire({
        inputs: { meterNumber: '12345678' },
      });

      if (result.status !== 'FOUND') {
        throw new Error(`expected FOUND, got ${result.status}`);
      }
      expect(result.amountDue.equals(new Money('200', 'EGP'))).toBe(true);
      expect(result.amountDue.currency).toBe('EGP');
      expect(result).toMatchObject({
        billRef: 'EB-12345678',
        customerName: 'Test Customer',
        dueDate: '2026-12-31',
      });
    });

    it('refuses to round: an amount with more than 2 decimals is a bug, so it throws and sends nothing', async () => {
      const request = payRequest({ amount: new Money('10.005', 'EGP') });

      await expect(adapter.pay(request)).rejects.toBeInstanceOf(
        DomainValidationError,
      );
      await expect(adapter.pay(request)).rejects.toMatchObject({
        code: 'BILLER_AMOUNT_PRECISION',
      });
      expect(stub.requests).toHaveLength(0);
    });

    it('does not accept another currency', async () => {
      const request = payRequest({ amount: new Money('10', 'USD') });

      await expect(adapter.pay(request)).rejects.toMatchObject({
        code: 'BILLER_CURRENCY_NOT_SUPPORTED',
      });
      expect(stub.requests).toHaveLength(0);
    });
  });

  describe('a missing meter number is a PayLink bug', () => {
    it('throws from inquire and sends nothing', async () => {
      await expect(adapter.inquire({ inputs: {} })).rejects.toMatchObject({
        code: 'BILLER_INPUT_MISSING',
      });
      expect(stub.requests).toHaveLength(0);
    });

    it('throws from pay and sends nothing', async () => {
      await expect(
        adapter.pay(payRequest({ inputs: {} })),
      ).rejects.toMatchObject({ code: 'BILLER_INPUT_MISSING' });
      expect(stub.requests).toHaveLength(0);
    });
  });

  describe('refusals are translated, and ElectroCo wording never leaks', () => {
    it.each([
      ['an unknown meter', '00000000', '200.00', 'INVALID_ACCOUNT'],
      ['an amount above the bill', '12345678', '200.01', 'AMOUNT_NOT_ACCEPTED'],
    ])('%s becomes %s', async (_name, meterNumber, amount, reasonCode) => {
      const result = await adapter.pay(
        payRequest({
          inputs: { meterNumber },
          amount: new Money(amount, 'EGP'),
        }),
      );

      expect(result).toMatchObject({ status: 'REFUSED', reasonCode });
      expect(JSON.stringify(result)).not.toMatch(
        /METER_NOT_FOUND|AMOUNT_MISMATCH|No such meter|Too much/,
      );
    });

    it('turns a refusal code it does not know into REJECTED_BY_BILLER with a fixed message', async () => {
      stub.mode = 'REFUSE';

      const result = await adapter.pay(payRequest());

      expect(result).toEqual({
        status: 'REFUSED',
        reasonCode: 'REJECTED_BY_BILLER',
        message: 'ElectroCo rejected the payment',
      });
      expect(JSON.stringify(result)).not.toMatch(
        /SIMULATED_REFUSAL|Refused on purpose/,
      );
    });

    it('treats a 400 as a refusal: ElectroCo looked at the request and did not accept it', async () => {
      stub.mode = 'BAD_REQUEST';

      expect(await adapter.pay(payRequest())).toMatchObject({
        status: 'REFUSED',
        reasonCode: 'REJECTED_BY_BILLER',
      });
    });
  });

  describe('an answer that cannot be trusted means the outcome is unknown', () => {
    it.each([
      'SERVER_ERROR',
      'GARBAGE_BODY',
      'DROP_CONNECTION',
      'REDIRECT',
    ] as const)(
      '%s: pay and queryStatus answer TIMEOUT, inquire answers UNAVAILABLE',
      async (mode) => {
        stub.mode = mode;

        expect(await adapter.pay(payRequest())).toEqual({ status: 'TIMEOUT' });
        expect(await adapter.queryStatus('PL-ANY')).toEqual({
          status: 'TIMEOUT',
        });
        expect(
          await adapter.inquire({ inputs: { meterNumber: '12345678' } }),
        ).toEqual({ status: 'UNAVAILABLE' });
      },
    );
  });

  describe('timeout (hard case 2)', () => {
    it('gives up after the read timeout and returns TIMEOUT instead of throwing', async () => {
      stub.mode = 'NO_ANSWER';
      const startedAt = Date.now();

      const result = await adapter.pay(payRequest());

      const elapsed = Date.now() - startedAt;
      expect(result).toEqual({ status: 'TIMEOUT' });
      expect(elapsed).toBeGreaterThanOrEqual(TIMEOUT_MS - 20);
      expect(elapsed).toBeLessThan(STUB_DELAY_MS);
    });

    it('lets a re-query find the payment the biller processed after the caller gave up', async () => {
      const request = payRequest();
      stub.mode = 'NO_ANSWER';
      expect(await adapter.pay(request)).toEqual({ status: 'TIMEOUT' });

      await stub.waitForIdle();
      stub.mode = 'ACCEPT';

      expect(await adapter.queryStatus(request.reference)).toMatchObject({
        status: 'PAID',
      });
    });
  });

  describe('retries are safe because the reference is always sent', () => {
    it('sends the same reference on every call, and the biller pays once', async () => {
      const request = payRequest();

      const first = await adapter.pay(request);
      const second = await adapter.pay(request);

      expect(first.status).toBe('PAID');
      expect(second).toEqual(first);

      const sent = stub.requests
        .filter((received) => received.method === 'POST')
        .map((received) => (received.body as { reference: string }).reference);
      expect(sent).toEqual([request.reference, request.reference]);
    });

    it('can repeat a payment that timed out without paying twice', async () => {
      const request = payRequest();
      stub.mode = 'NO_ANSWER';
      expect(await adapter.pay(request)).toEqual({ status: 'TIMEOUT' });
      await stub.waitForIdle();
      stub.mode = 'ACCEPT';

      const retried = await adapter.pay(request);
      const status = await adapter.queryStatus(request.reference);

      expect(retried.status).toBe('PAID');
      expect(status).toEqual(retried);
    });
  });

  describe('registration', () => {
    it('is registered with one line, so the factory finds it by biller code', async () => {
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

      const factory = moduleRef.get<BillerAdapterFactory>(
        BILLER_ADAPTER_FACTORY,
      );

      expect(factory.forCode('ELECTROCO')).toBeInstanceOf(ElectroCoV1Adapter);
      await moduleRef.close();
    });
  });
});
