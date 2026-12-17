import type {
  BillerAdapter,
  BillerAdapterFactory,
  BillerStatusResult,
} from '../../biller-integration/index.js';
import type { CatalogQueryPort } from '../../biller-catalog/index.js';
import type {
  BillerOutcomeLogger,
  PaymentCoreView,
  PaymentQueryPort,
} from '../../payments/index.js';
import { describe, expect, it, vi } from 'vitest';

import type { PaymentOutcomeApplier } from './payment-creation.types.js';
import { PaymentRequeryService } from './payment-requery.service.js';
import type { PaymentRequeryJob } from './payment-requery.types.js';

const JOB: PaymentRequeryJob = {
  paymentId: 'payment-1',
  reference: 'PAY-1',
  attempt: 1,
};

function paymentView(
  overrides: Partial<PaymentCoreView> = {},
): PaymentCoreView {
  return {
    id: 'payment-1',
    reference: 'PAY-1',
    customerId: 'customer-1',
    billerId: 'biller-1',
    agentId: null,
    agentWalletId: null,
    billAccountRef: null,
    billerReference: null,
    amount: '350.00',
    fee: '2.50',
    commission: '0.00',
    total: '352.50',
    status: 'UNKNOWN',
    failureReason: null,
    failureCode: null,
    createdAt: new Date('2026-12-17T09:00:00.000Z'),
    updatedAt: new Date('2026-12-17T09:00:00.000Z'),
    history: [],
    ...overrides,
  };
}

function createHarness(
  statusResult: BillerStatusResult = {
    status: 'PAID',
    billerReference: 'ELC-REF-1',
  },
  payment: PaymentCoreView | null = paymentView(),
) {
  const payments = {
    findByReference: vi.fn().mockResolvedValue(payment),
  } as unknown as PaymentQueryPort;

  const catalog = {
    findBillerById: vi.fn().mockResolvedValue({
      id: 'biller-1',
      code: 'ELECTROCO',
      name: 'ElectroCo',
      isActive: true,
    }),
  } as unknown as CatalogQueryPort;

  const adapter = {
    code: 'ELECTROCO',
    capabilities: { liveInquiry: true, asyncPayments: false },
    inquire: vi.fn(),
    pay: vi.fn(),
    queryStatus: vi.fn().mockResolvedValue(statusResult),
  } as unknown as BillerAdapter;
  const adapters = {
    forCode: vi.fn().mockReturnValue(adapter),
  } as unknown as BillerAdapterFactory;

  const outcomes = {
    applyBillerOutcome: vi.fn().mockResolvedValue({
      paymentId: 'payment-1',
      reference: 'PAY-1',
      outcomeStatus: 'COMPLETED',
      disposition: 'APPLIED',
      reason: 'COMPLETED',
      currentStatus: 'COMPLETED',
    }),
  } as unknown as Pick<PaymentOutcomeApplier, 'applyBillerOutcome'>;

  const logger: BillerOutcomeLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };

  const service = new PaymentRequeryService(
    payments,
    catalog,
    adapters,
    outcomes,
    logger,
  );

  return { service, payments, catalog, adapter, adapters, outcomes, logger };
}

describe('PaymentRequeryService', () => {
  it('applies a confirmed biller payment through the outcome handler', async () => {
    const harness = createHarness();

    const result = await harness.service.requery(JOB);

    expect(harness.payments.findByReference).toHaveBeenCalledWith('PAY-1', {
      role: 'support',
    });
    expect(harness.catalog.findBillerById).toHaveBeenCalledWith('biller-1');
    expect(harness.adapters.forCode).toHaveBeenCalledWith('ELECTROCO');
    expect(harness.adapter.queryStatus).toHaveBeenCalledWith('PAY-1');
    expect(harness.outcomes.applyBillerOutcome).toHaveBeenCalledWith({
      paymentId: 'payment-1',
      reference: 'PAY-1',
      status: 'COMPLETED',
      source: 'REQUERY',
      actorId: 'system:payment-requery',
      metadata: { billerReference: 'ELC-REF-1' },
    });
    expect(result).toMatchObject({ status: 'COMPLETED', attempt: 1 });
  });

  it('applies a definitive refusal as a refundable failure', async () => {
    const harness = createHarness({
      status: 'REFUSED',
      reasonCode: 'REJECTED_BY_BILLER',
      message: 'ElectroCo rejected the payment',
    });

    await harness.service.requery(JOB);

    expect(harness.outcomes.applyBillerOutcome).toHaveBeenCalledWith({
      paymentId: 'payment-1',
      reference: 'PAY-1',
      status: 'FAILED',
      reason: 'The biller refused this payment.',
      failureCode: 'BILLER_REFUSED',
      source: 'REQUERY',
      actorId: 'system:payment-requery',
    });
  });

  it('maps re-query suspended-account refusal to the safe failure code and keeps the raw code', async () => {
    const harness = createHarness({
      status: 'REFUSED',
      reasonCode: 'ACCOUNT_SUSPENDED',
      message: 'AquaCo says this account is suspended',
      billerReasonCode: 'AQ-106',
    });

    await harness.service.requery(JOB);

    expect(harness.outcomes.applyBillerOutcome).toHaveBeenCalledWith({
      paymentId: 'payment-1',
      reference: 'PAY-1',
      status: 'FAILED',
      reason: 'That account is suspended at the biller.',
      failureCode: 'BILLER_ACCOUNT_SUSPENDED',
      billerReasonCode: 'AQ-106',
      source: 'REQUERY',
      actorId: 'system:payment-requery',
    });
  });

  it.each<BillerStatusResult>([
    { status: 'TIMEOUT' },
    { status: 'NOT_FOUND' },
    { status: 'ACCEPTED_PENDING', billerReference: 'ELC-PENDING' },
  ])(
    'leaves the payment UNKNOWN when the biller returns $status',
    async (statusResult) => {
      const harness = createHarness(statusResult);

      const result = await harness.service.requery(JOB);

      expect(harness.outcomes.applyBillerOutcome).not.toHaveBeenCalled();
      expect(result).toMatchObject({ status: 'UNRESOLVED', attempt: 1 });
      expect(harness.logger.warn).toHaveBeenCalledWith(
        'payment.requery.unresolved',
        expect.objectContaining({
          paymentId: 'payment-1',
          reference: 'PAY-1',
          attempt: 1,
        }),
      );
    },
  );

  it('does not call the biller when the payment is no longer UNKNOWN', async () => {
    const harness = createHarness(undefined, paymentView({ status: 'COMPLETED' }));

    const result = await harness.service.requery(JOB);

    expect(harness.adapter.queryStatus).not.toHaveBeenCalled();
    expect(harness.outcomes.applyBillerOutcome).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: 'SKIPPED' });
  });

  it('does not run a fourth attempt', async () => {
    const harness = createHarness();

    const result = await harness.service.requery({ ...JOB, attempt: 4 });

    expect(harness.payments.findByReference).not.toHaveBeenCalled();
    expect(harness.adapter.queryStatus).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: 'SKIPPED', reason: 'ATTEMPT_LIMIT' });
  });

  it('does not call the biller when the payment no longer exists', async () => {
    const harness = createHarness(undefined, null);

    const result = await harness.service.requery(JOB);

    expect(harness.adapter.queryStatus).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: 'SKIPPED', reason: 'NOT_FOUND' });
  });

  it('throws a retryable error when the outcome handler hits a version conflict', async () => {
    const harness = createHarness();
    vi.mocked(harness.outcomes.applyBillerOutcome).mockResolvedValueOnce({
      paymentId: 'payment-1',
      reference: 'PAY-1',
      outcomeStatus: 'COMPLETED',
      disposition: 'REJECTED',
      reason: 'VERSION_CONFLICT',
    });

    await expect(harness.service.requery(JOB)).rejects.toThrow(
      /version conflict/i,
    );
  });
});
