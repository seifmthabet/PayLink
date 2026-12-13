import { Money } from '@repo/shared-kernel';
import type {
  NetCoBatchOptions,
  NetCoBatchStore,
  NetCoPaymentRecord,
  NetCoQueueInput,
} from '../../application/netco-batch.port.js';
import { NetCoAdapter } from './netco.adapter.js';

const options: NetCoBatchOptions = {
  pollIntervalMs: 30_000,
  retryDelayMs: 60_000,
  maxRetryDelayMs: 3_600_000,
  leaseMs: 120_000,
  uploadTime: '00:00',
  timeZone: 'UTC',
};

describe('NetCoAdapter', () => {
  let queued: NetCoQueueInput[];
  let payment: NetCoPaymentRecord | null;
  let store: NetCoBatchStore;
  let adapter: NetCoAdapter;

  beforeEach(() => {
    queued = [];
    payment = null;
    store = {
      enqueue: vi.fn(async (input) => {
        queued.push(input);
        payment = {
          ...input,
          state: 'QUEUED',
          batchReference: null,
          billerReference: null,
          errorCode: null,
        };
      }),
      findPayment: vi.fn(async () => payment),
    } as unknown as NetCoBatchStore;
    adapter = new NetCoAdapter(store, options);
  });

  it('queues an exact EGP amount and returns pending until the daily result arrives', async () => {
    const request = {
      reference: 'PL-NETCO-1',
      inputs: { account: ' NC-5001 ' },
      amount: new Money('10.00', 'EGP'),
    };

    await expect(adapter.pay(request)).resolves.toEqual({
      status: 'ACCEPTED_PENDING',
    });
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      reference: request.reference,
      account: 'NC-5001',
      amount: '10.00',
    });
    expect(queued[0]?.businessDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('does not support inquiry and maps persisted results to canonical outcomes', async () => {
    await expect(adapter.inquire({ inputs: {} })).resolves.toEqual({
      status: 'NOT_SUPPORTED',
    });

    payment = paymentRecord({ state: 'PAID', billerReference: 'NB0001' });
    await expect(adapter.queryStatus('PL-NETCO-1')).resolves.toEqual({
      status: 'PAID',
      billerReference: 'NB0001',
    });

    payment = paymentRecord({
      state: 'REFUSED',
      errorCode: 'ACCOUNT_NOT_FOUND',
    });
    await expect(adapter.queryStatus('PL-NETCO-1')).resolves.toMatchObject({
      status: 'REFUSED',
      reasonCode: 'INVALID_ACCOUNT',
    });

    payment = paymentRecord({ state: 'RESULT_INVALID' });
    await expect(adapter.queryStatus('PL-NETCO-1')).resolves.toEqual({
      status: 'TIMEOUT',
    });

    payment = null;
    await expect(adapter.queryStatus('missing')).resolves.toEqual({
      status: 'NOT_FOUND',
    });
  });

  it('rejects missing accounts, non-EGP amounts, and precision loss before queueing', async () => {
    await expect(
      adapter.pay({
        reference: 'PL-MISSING',
        inputs: {},
        amount: new Money('10.00', 'EGP'),
      }),
    ).rejects.toMatchObject({ code: 'BILLER_INPUT_MISSING' });

    await expect(
      adapter.pay({
        reference: 'PL-USD',
        inputs: { account: 'NC-5001' },
        amount: new Money('10.00', 'USD'),
      }),
    ).rejects.toMatchObject({ code: 'BILLER_CURRENCY_NOT_SUPPORTED' });

    await expect(
      adapter.pay({
        reference: 'PL-PRECISION',
        inputs: { account: 'NC-5001' },
        amount: new Money('10.001', 'EGP'),
      }),
    ).rejects.toMatchObject({ code: 'BILLER_AMOUNT_PRECISION' });

    expect(queued).toHaveLength(0);
  });
});

function paymentRecord(
  overrides: Partial<NetCoPaymentRecord> = {},
): NetCoPaymentRecord {
  return {
    reference: 'PL-NETCO-1',
    account: 'NC-5001',
    amount: '10.00',
    businessDate: '2026-12-10',
    state: 'PROCESSING',
    batchReference: null,
    billerReference: null,
    errorCode: null,
    ...overrides,
  };
}
