import type { PaymentOutcomeResult } from '@repo/contracts';
import type {
  BillerOutcomeHandler,
  PaymentCoreView,
  PaymentQueryPort,
} from '../../../payments/index.js';
import type {
  BillerIdentityView,
  CatalogQueryPort,
} from '../../../biller-catalog/index.js';
import type {
  NetCoBatchClient,
  NetCoBatchOptions,
  NetCoBatchPoll,
  NetCoBatchPollResult,
  NetCoBatchStore,
  NetCoBatchSubmission,
  NetCoBatchUploadResult,
  NetCoPendingOutcome,
} from '../../application/netco-batch.port.js';
import { NetCoResultMismatchError } from '../../application/netco-batch.port.js';
import { NetCoBatchWorker } from './netco-batch.worker.js';

const options: NetCoBatchOptions = {
  pollIntervalMs: 1000,
  retryDelayMs: 1000,
  maxRetryDelayMs: 60_000,
  leaseMs: 10_000,
  uploadTime: '00:00',
  timeZone: 'UTC',
};

describe('NetCoBatchWorker', () => {
  const now = new Date('2026-12-10T02:00:00.000Z');
  let storeMocks: ReturnType<typeof createStoreMocks>;
  let clientMocks: ReturnType<typeof createClientMocks>;
  let paymentMocks: ReturnType<typeof createPaymentMocks>;
  let catalogMocks: ReturnType<typeof createCatalogMocks>;
  let outcomeMocks: ReturnType<typeof createOutcomeMocks>;
  let store: NetCoBatchStore;
  let client: NetCoBatchClient;
  let payments: PaymentQueryPort;
  let catalog: CatalogQueryPort;
  let outcomes: BillerOutcomeHandler;
  let worker: NetCoBatchWorker;

  beforeEach(() => {
    storeMocks = createStoreMocks();
    clientMocks = createClientMocks();
    paymentMocks = createPaymentMocks();
    catalogMocks = createCatalogMocks();
    outcomeMocks = createOutcomeMocks();
    store = storeMocks as unknown as NetCoBatchStore;
    client = clientMocks;
    payments = paymentMocks as unknown as PaymentQueryPort;
    catalog = catalogMocks as unknown as CatalogQueryPort;
    outcomes = outcomeMocks as unknown as BillerOutcomeHandler;
    worker = new NetCoBatchWorker(
      store,
      client,
      options,
      payments,
      catalog,
      outcomes,
    );
  });

  it('submits one eligible daily batch and leases it before the HTTP call', async () => {
    const batch: NetCoBatchSubmission = {
      id: 'batch-id',
      businessDate: '2026-12-09',
      fileName: 'netco-2026-12-09.csv',
      content: 'reference,account,amount\nPL-NETCO-1,NC-5001,10.00\n',
      attempt: 1,
    };
    storeMocks.claimBatch.mockResolvedValue(batch);
    storeMocks.claimDueBatch.mockResolvedValue(null);

    await worker.runOnce(now);

    expect(storeMocks.claimBatch).toHaveBeenCalledWith(
      '2026-12-09',
      now,
      options.leaseMs,
    );
    expect(clientMocks.upload).toHaveBeenCalledWith(batch);
    expect(storeMocks.markBatchSubmitted).toHaveBeenCalledWith(
      batch.id,
      'NB0001',
      new Date(now.getTime() + options.pollIntervalMs),
    );
  });

  it('retries an ambiguous upload without treating it as a refusal', async () => {
    const batch: NetCoBatchSubmission = {
      id: 'batch-id',
      businessDate: '2026-12-09',
      fileName: 'netco-2026-12-09.csv',
      content: 'reference,account,amount\nPL-NETCO-1,NC-5001,10.00\n',
      attempt: 2,
    };
    storeMocks.claimBatch.mockResolvedValue(batch);
    clientMocks.upload.mockResolvedValue({
      kind: 'UNKNOWN',
      message: 'connection timed out',
    });

    await worker.runOnce(now);

    expect(storeMocks.retryBatch).toHaveBeenCalledWith(
      batch.id,
      'connection timed out',
      new Date(now.getTime() + 2000),
    );
    expect(storeMocks.rejectBatch).not.toHaveBeenCalled();
  });

  it('polls completed results through the payment outcome handler', async () => {
    const poll: NetCoBatchPoll = {
      id: 'batch-id',
      businessDate: '2026-12-09',
      batchReference: 'NB0001',
      attempt: 1,
    };
    storeMocks.claimDueBatch.mockResolvedValue(poll);
    clientMocks.fetchResult.mockResolvedValue({
      kind: 'COMPLETE',
      content:
        'reference,status,error_code,biller_reference\nPL-NETCO-1,PAID,,NB0001-P1\n',
    });
    const pending: NetCoPendingOutcome = {
      reference: 'PL-NETCO-1',
      amount: '10.00',
      account: 'NC-5001',
      businessDate: '2026-12-09',
      status: 'PAID',
      errorCode: '',
      billerReference: 'NB0001-P1',
    };
    storeMocks.listPendingOutcomes.mockResolvedValue([pending]);
    paymentMocks.findByReference.mockResolvedValue({
      id: 'payment-id',
      reference: pending.reference,
      customerId: 'customer-id',
      billerId: 'netco-id',
      agentId: null,
      agentWalletId: null,
      billAccountRef: pending.account,
      billerReference: null,
      amount: pending.amount,
      fee: '0.00',
      commission: '0.00',
      total: pending.amount,
      status: 'SENT_TO_BILLER',
      failureReason: null,
      failureCode: null,
      createdAt: now,
      updatedAt: now,
      history: [],
    });
    catalogMocks.findBillerById.mockResolvedValue({
      id: 'netco-id',
      code: 'NETCO',
      name: 'NetCo',
      isActive: true,
    });

    await worker.runOnce(now);

    expect(storeMocks.completeBatch).toHaveBeenCalledWith('batch-id', [
      {
        reference: 'PL-NETCO-1',
        status: 'PAID',
        errorCode: '',
        billerReference: 'NB0001-P1',
      },
    ]);
    expect(outcomeMocks.applyBillerOutcome).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentId: 'payment-id',
        reference: 'PL-NETCO-1',
        status: 'COMPLETED',
        source: 'RECONCILIATION',
        actorId: 'system:netco-batch',
      }),
    );
    expect(storeMocks.markOutcomeApplied).toHaveBeenCalledWith('PL-NETCO-1');
  });

  it('does not apply a result when its payment identity or amount does not match', async () => {
    storeMocks.listPendingOutcomes.mockResolvedValue([
      {
        reference: 'PL-NETCO-1',
        amount: '10.00',
        account: 'NC-5001',
        businessDate: '2026-12-09',
        status: 'PAID',
        errorCode: '',
        billerReference: 'NB0001-P1',
      },
    ]);
    paymentMocks.findByReference.mockResolvedValue({
      id: 'payment-id',
      reference: 'PL-NETCO-1',
      customerId: 'customer-id',
      billerId: 'other-biller',
      agentId: null,
      agentWalletId: null,
      billAccountRef: 'NC-5001',
      billerReference: null,
      amount: '10.00',
      fee: '0.00',
      commission: '0.00',
      total: '10.00',
      status: 'SENT_TO_BILLER',
      failureReason: null,
      failureCode: null,
      createdAt: now,
      updatedAt: now,
      history: [],
    });

    await worker.runOnce(now);

    expect(outcomeMocks.applyBillerOutcome).not.toHaveBeenCalled();
    expect(storeMocks.markOutcomeApplied).not.toHaveBeenCalled();
  });

  it('marks a result with an incomplete reference set invalid instead of polling it forever', async () => {
    const poll: NetCoBatchPoll = {
      id: 'batch-id',
      businessDate: '2026-12-09',
      batchReference: 'NB0001',
      attempt: 1,
    };
    storeMocks.claimDueBatch.mockResolvedValue(poll);
    clientMocks.fetchResult.mockResolvedValue({
      kind: 'COMPLETE',
      content:
        'reference,status,error_code,biller_reference\nPL-NETCO-1,PAID,,NB-P1\n',
    });
    storeMocks.completeBatch.mockRejectedValue(new NetCoResultMismatchError());

    await worker.runOnce(now);

    expect(storeMocks.markBatchResultInvalid).toHaveBeenCalledWith(
      'batch-id',
      'NetCo result rows do not match the submitted batch',
    );
  });
});

function createStoreMocks() {
  return {
    markBatchSubmitted: vi.fn(
      async (_id: string, _reference: string, _nextPollAt: Date) => undefined,
    ),
    retryBatch: vi.fn(
      async (_id: string, _error: string, _retryAt: Date) => undefined,
    ),
    rejectBatch: vi.fn(
      async (_id: string, _code: string, _message: string) => undefined,
    ),
    rescheduleBatchPoll: vi.fn(
      async (_id: string, _nextPollAt: Date) => undefined,
    ),
    completeBatch: vi.fn(
      async (
        _id: string,
        _rows: Parameters<NetCoBatchStore['completeBatch']>[1],
      ) => undefined,
    ),
    markBatchResultInvalid: vi.fn(
      async (_id: string, _message: string) => undefined,
    ),
    claimBatch: vi.fn(
      async (
        _eligibleThrough: string,
        _now: Date,
        _leaseMs: number,
      ): Promise<NetCoBatchSubmission | null> => null,
    ),
    claimDueBatch: vi.fn(
      async (_now: Date, _leaseMs: number): Promise<NetCoBatchPoll | null> =>
        null,
    ),
    listPendingOutcomes: vi.fn(
      async (_limit: number): Promise<readonly NetCoPendingOutcome[]> => [],
    ),
    markOutcomeApplied: vi.fn(async (_reference: string) => undefined),
  };
}

function createClientMocks() {
  return {
    upload: vi.fn(
      async (
        _batch: NetCoBatchSubmission,
      ): Promise<NetCoBatchUploadResult> => ({
        kind: 'ACCEPTED',
        batchReference: 'NB0001',
      }),
    ),
    fetchResult: vi.fn(
      async (_reference: string): Promise<NetCoBatchPollResult> => ({
        kind: 'PROCESSING',
      }),
    ),
  };
}

function createPaymentMocks() {
  return {
    findByReference: vi.fn(
      async (
        _reference: string,
        _scope: Parameters<PaymentQueryPort['findByReference']>[1],
      ): Promise<PaymentCoreView | null> => null,
    ),
  };
}

function createCatalogMocks() {
  return {
    findBillerById: vi.fn(
      async (_id: string): Promise<BillerIdentityView | null> => null,
    ),
  };
}

function createOutcomeMocks() {
  return {
    applyBillerOutcome: vi.fn(async (): Promise<PaymentOutcomeResult> => ({
      paymentId: 'payment-id',
      reference: 'PL-NETCO-1',
      outcomeStatus: 'COMPLETED',
      disposition: 'APPLIED',
      reason: 'COMPLETED',
    })),
  };
}
