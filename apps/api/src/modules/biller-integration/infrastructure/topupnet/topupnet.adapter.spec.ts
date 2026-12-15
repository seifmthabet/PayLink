import { Money } from '@repo/shared-kernel';
import { describeBillerAdapterContract } from '../../../../../test/contracts/biller-adapter.contract.js';
import { createTopUpNetContractSubject } from '../../../../../test/contracts/topupnet-subject.js';
import {
  startTopUpNetStub,
  type TopUpNetStub,
} from '../../../../../test/contracts/topupnet-stub-server.js';
import { findClosedPort } from '../../../../../test/contracts/electroco-stub-server.js';
import type { BillerPaymentRequest } from '../../application/biller-adapter.types.js';
import { TopUpNetAdapter } from './topupnet.adapter.js';

const TIMEOUT_MS = 500;
const STUB_DELAY_MS = 1500;
const CALLBACK_URL = 'http://localhost:3000/v1/callbacks/topupnet';

describeBillerAdapterContract(
  'TopUpNetAdapter against the TopUpNet REST stub',
  async () => {
    const stub = await startTopUpNetStub({ delayMs: STUB_DELAY_MS });
    const deadPort = await findClosedPort();

    return createTopUpNetContractSubject({
      baseUrl: stub.baseUrl,
      callbackUrl: CALLBACK_URL,
      timeoutMs: TIMEOUT_MS,
      deadBaseUrl: `http://127.0.0.1:${deadPort}`,
      arrange: (scenario) => {
        stub.mode = scenario;
      },
      dispose: () => stub.close(),
    });
  },
);

describe('TopUpNetAdapter', () => {
  let stub: TopUpNetStub;
  let adapter: TopUpNetAdapter;
  let counter = 0;

  const request = (
    overrides: Partial<BillerPaymentRequest> = {},
  ): BillerPaymentRequest => {
    counter += 1;
    return {
      reference: `PL-TOPUP-${counter}`,
      inputs: { msisdn: '01000000001' },
      amount: new Money('10.00', 'EGP'),
      ...overrides,
    };
  };

  beforeEach(async () => {
    stub = await startTopUpNetStub({ delayMs: STUB_DELAY_MS });
    adapter = new TopUpNetAdapter({
      baseUrl: stub.baseUrl,
      callbackUrl: CALLBACK_URL,
      callbackSecret: 'test-secret-topupnet-callback',
      timeoutMs: TIMEOUT_MS,
    });
  });

  afterEach(async () => stub.close());

  it('posts the payment reference, msisdn, exact amount and callback URL', async () => {
    const payment = request();
    expect(await adapter.pay(payment)).toMatchObject({
      status: 'ACCEPTED_PENDING',
      billerReference: 'TN-000001',
    });
    expect(stub.requests[0]).toMatchObject({
      method: 'POST',
      path: '/v1/topups',
      body: {
        reference: payment.reference,
        msisdn: '01000000001',
        amount: '10.00',
        callback_url: CALLBACK_URL,
      },
    });
  });

  it('does not support live inquiry', async () => {
    expect(adapter.capabilities).toEqual({
      liveInquiry: false,
      asyncPayments: true,
    });
    expect(
      await adapter.inquire({ inputs: { msisdn: '01000000001' } }),
    ).toEqual({ status: 'NOT_SUPPORTED' });
  });

  it('maps terminal status and missing references', async () => {
    const payment = request();
    await adapter.pay(payment);
    expect(await adapter.queryStatus(payment.reference)).toMatchObject({
      status: 'PAID',
      billerReference: 'TN-000001',
    });
    expect(await adapter.queryStatus('PL-NOT-FOUND')).toEqual({
      status: 'NOT_FOUND',
    });

    stub.mode = 'REFUSE';
    const refusedPayment = request();
    await adapter.pay(refusedPayment);
    expect(await adapter.queryStatus(refusedPayment.reference)).toMatchObject({
      status: 'REFUSED',
      reasonCode: 'REJECTED_BY_BILLER',
    });
  });

  it('returns TIMEOUT when TopUpNet accepts but does not answer in time', async () => {
    stub.mode = 'NO_ANSWER';
    expect(await adapter.pay(request())).toEqual({ status: 'TIMEOUT' });
  });

  it('returns ACCEPTED_PENDING when a repeated reference has already been accepted', async () => {
    const payment = request();
    const first = await adapter.pay(payment);
    const retry = await adapter.pay(payment);
    expect(retry).toEqual(first);
  });

  it('rejects malformed input before sending and maps invalid mobile numbers', async () => {
    await expect(adapter.pay(request({ inputs: {} }))).rejects.toMatchObject({
      code: 'BILLER_INPUT_MISSING',
    });
    await expect(
      adapter.pay(request({ inputs: { msisdn: '123' } })),
    ).rejects.toMatchObject({ code: 'BILLER_INPUT_INVALID' });
    await expect(
      adapter.pay(request({ amount: new Money('10.005', 'EGP') })),
    ).rejects.toMatchObject({ code: 'BILLER_AMOUNT_PRECISION' });
    expect(stub.requests).toHaveLength(0);
  });

  it('maps a definitive validation refusal to a canonical reason', async () => {
    await expect(
      adapter.pay(request({ amount: new Money('2.00', 'EGP') })),
    ).resolves.toMatchObject({
      status: 'REFUSED',
      reasonCode: 'AMOUNT_NOT_ACCEPTED',
    });
  });
});
