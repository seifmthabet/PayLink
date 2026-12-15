import type { PaymentOutcomeResult } from '@repo/contracts';
import { Money } from '@repo/shared-kernel';
import type { Mock } from 'vitest';
import {
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import type { CatalogQueryPort } from '../../biller-catalog/index.js';
import type {
  PaymentCoreView,
  PaymentQueryPort,
} from './payment-query.port.js';
import { BillerOutcomeHandler } from './biller-outcome.handler.js';
import { TopUpNetCallbackService } from './topupnet-callback.service.js';

const payment: PaymentCoreView = {
  id: 'payment-1',
  reference: 'PL-1',
  customerId: 'customer-1',
  billerId: 'biller-1',
  agentId: null,
  agentWalletId: null,
  billAccountRef: '01000000001',
  billerReference: null,
  amount: '10.00',
  fee: '0.50',
  commission: '0.00',
  total: '10.50',
  status: 'SENT_TO_BILLER',
  failureReason: null,
  createdAt: new Date('2026-12-12T10:00:00.000Z'),
  updatedAt: new Date('2026-12-12T10:00:00.000Z'),
  history: [],
};

const callback = {
  event: 'topup.completed' as const,
  topup_id: 'TN-1',
  reference: 'PL-1',
  status: 'SUCCESS' as const,
  amount: '10.00',
  timestamp: '2026-12-12T10:00:00.000Z',
};

describe('TopUpNetCallbackService', () => {
  let findByReference: Mock<PaymentQueryPort['findByReference']>;
  let findBillerById: Mock<CatalogQueryPort['findBillerById']>;
  let applyBillerCallback: Mock<
    BillerOutcomeHandler['applyBillerCallback']
  >;
  let service: TopUpNetCallbackService;

  beforeEach(() => {
    findByReference = vi
      .fn<PaymentQueryPort['findByReference']>()
      .mockResolvedValue(payment);
    findBillerById = vi
      .fn<CatalogQueryPort['findBillerById']>()
      .mockResolvedValue({
        id: 'biller-1',
        code: 'TOPUPNET',
        name: 'TopUpNet',
        isActive: true,
      });
    applyBillerCallback = vi
      .fn<BillerOutcomeHandler['applyBillerCallback']>()
      .mockResolvedValue({
      paymentId: payment.id,
      reference: payment.reference,
      outcomeStatus: 'COMPLETED',
      disposition: 'APPLIED',
      reason: 'COMPLETED',
    } satisfies PaymentOutcomeResult);

    const payments: PaymentQueryPort = { findByReference };
    const catalog: CatalogQueryPort = {
      listActiveBillers: vi.fn(),
      findActiveBillerByCode: vi.fn(),
      findBillerById,
      findActivePayableService: vi.fn(),
    };
    const outcomes: Pick<BillerOutcomeHandler, 'applyBillerCallback'> = {
      applyBillerCallback,
    };
    service = new TopUpNetCallbackService(payments, catalog, outcomes);
  });

  it('resolves the TopUpNet payment and applies the completion through the outcome handler', async () => {
    await expect(service.handle(callback)).resolves.toMatchObject({
      disposition: 'APPLIED',
    });
    expect(findByReference).toHaveBeenCalledWith('PL-1', { role: 'support' });
    expect(findBillerById).toHaveBeenCalledWith('biller-1');
    expect(applyBillerCallback).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentId: 'payment-1',
        reference: 'PL-1',
        status: 'COMPLETED',
        source: 'CALLBACK',
        actorId: 'system:topupnet-callback',
        metadata: { billerReference: 'TN-1' },
      }),
      {
        billerCode: 'TOPUPNET',
        externalReference: 'TN-1',
        status: 'SUCCESS',
        paymentId: 'payment-1',
      },
    );
  });

  it('maps callback failure to a sanitized payment failure reason', async () => {
    await service.handle({
      ...callback,
      status: 'FAILED',
      failure_code: 'OPERATOR_REJECTED',
    });
    expect(applyBillerCallback).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'FAILED',
        reason: 'TopUpNet rejected the top-up',
      }),
      expect.objectContaining({ status: 'FAILED' }),
    );
  });

  it('does not disclose non-TopUpNet payment references', async () => {
    findBillerById.mockResolvedValue({
      id: 'biller-1',
      code: 'OTHER',
      name: 'Other',
      isActive: true,
    });
    await expect(service.handle(callback)).rejects.toBeInstanceOf(
      EntityNotFoundError,
    );
    expect(applyBillerCallback).not.toHaveBeenCalled();
  });

  it('rejects a callback whose amount differs from the payment amount', async () => {
    await expect(
      service.handle({ ...callback, amount: '11.00' }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    expect(applyBillerCallback).not.toHaveBeenCalled();
  });

  it('rejects malformed callback money', async () => {
    await expect(
      service.handle({ ...callback, amount: 'not-money' }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    expect(new Money(payment.amount, 'EGP').toFixed(2)).toBe('10.00');
    expect(applyBillerCallback).not.toHaveBeenCalled();
  });
});
