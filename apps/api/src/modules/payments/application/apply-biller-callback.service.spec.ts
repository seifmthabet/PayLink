import type { PaymentOutcomeResult } from '@repo/contracts';
import type { Mock } from 'vitest';

import {
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import type { CatalogQueryPort } from '../../biller-catalog/index.js';
import { ApplyBillerCallbackService } from './apply-biller-callback.service.js';
import type { BillerOutcomeHandler } from './biller-outcome.handler.js';
import type {
  PaymentCoreView,
  PaymentQueryPort,
} from './payment-query.port.js';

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
  failureCode: null,
  createdAt: new Date('2026-12-12T10:00:00.000Z'),
  updatedAt: new Date('2026-12-12T10:00:00.000Z'),
  history: [],
};

const callback = {
  billerCode: 'TESTBILLER',
  reference: 'PL-1',
  externalReference: 'TN-1',
  status: 'COMPLETED' as const,
  amount: '10.00',
};

describe('ApplyBillerCallbackService', () => {
  let findByReference: Mock<PaymentQueryPort['findByReference']>;
  let findBillerById: Mock<CatalogQueryPort['findBillerById']>;
  let applyBillerCallback: Mock<
    BillerOutcomeHandler['applyBillerCallback']
  >;
  let service: ApplyBillerCallbackService;
  const appliedResult: PaymentOutcomeResult = {
    paymentId: payment.id,
    reference: payment.reference,
    outcomeStatus: 'COMPLETED',
    disposition: 'APPLIED',
    reason: 'COMPLETED',
  };

  beforeEach(() => {
    findByReference = vi
      .fn<PaymentQueryPort['findByReference']>()
      .mockResolvedValue(payment);
    findBillerById = vi
      .fn<CatalogQueryPort['findBillerById']>()
      .mockResolvedValue({
        id: 'biller-1',
        code: 'TESTBILLER',
        name: 'Test Biller',
        isActive: true,
      });
    applyBillerCallback = vi
      .fn<BillerOutcomeHandler['applyBillerCallback']>()
      .mockResolvedValue(appliedResult);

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
    service = new ApplyBillerCallbackService(payments, catalog, outcomes);
  });

  it('resolves the payment and applies the callback through the outcome handler', async () => {
    await expect(service.apply(callback)).resolves.toMatchObject({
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
        actorId: 'system:biller-callback',
        metadata: { billerReference: 'TN-1' },
      }),
      {
        billerCode: 'TESTBILLER',
        externalReference: 'TN-1',
        status: 'COMPLETED',
        paymentId: 'payment-1',
      },
    );
  });

  it('maps callback failure to a safe customer failure code and message', async () => {
    await service.apply({
      ...callback,
      status: 'FAILED',
      failureCode: 'OPERATOR_REJECTED',
      failureReason: 'Biller rejected the top-up',
    });
    expect(applyBillerCallback).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'FAILED',
        reason: 'The biller refused this payment.',
        failureCode: 'BILLER_REFUSED',
      }),
      expect.objectContaining({ status: 'FAILED' }),
    );
  });

  it('maps canonical callback failure codes without exposing raw text', async () => {
    await service.apply({
      ...callback,
      status: 'FAILED',
      failureCode: 'ACCOUNT_SUSPENDED',
      failureReason: 'TopUpNet says card is suspended',
    });
    expect(applyBillerCallback).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'FAILED',
        reason: 'That account is suspended at the biller.',
        failureCode: 'BILLER_ACCOUNT_SUSPENDED',
      }),
      expect.objectContaining({ status: 'FAILED' }),
    );
  });

  it('rejects an unknown payment reference', async () => {
    findByReference.mockResolvedValue(null);

    await expect(service.apply(callback)).rejects.toMatchObject({
      kind: 'NOT_FOUND',
      code: 'PAYMENT_NOT_FOUND',
    });
    expect(findBillerById).not.toHaveBeenCalled();
    expect(applyBillerCallback).not.toHaveBeenCalled();
  });

  it('rejects a callback whose biller does not own the payment', async () => {
    findBillerById.mockResolvedValue({
      id: 'biller-1',
      code: 'OTHER',
      name: 'Other',
      isActive: true,
    });

    await expect(service.apply(callback)).rejects.toBeInstanceOf(
      EntityNotFoundError,
    );
    expect(applyBillerCallback).not.toHaveBeenCalled();
  });

  it('rejects a callback whose payment biller is missing', async () => {
    findBillerById.mockResolvedValue(null);

    await expect(service.apply(callback)).rejects.toBeInstanceOf(
      EntityNotFoundError,
    );
    expect(applyBillerCallback).not.toHaveBeenCalled();
  });

  it('rejects a callback whose amount differs from the payment amount', async () => {
    await expect(
      service.apply({ ...callback, amount: '11.00' }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    expect(applyBillerCallback).not.toHaveBeenCalled();
  });

  it('rejects malformed callback money', async () => {
    await expect(
      service.apply({ ...callback, amount: 'not-money' }),
    ).rejects.toMatchObject({ code: 'INVALID_CALLBACK_AMOUNT' });
    expect(applyBillerCallback).not.toHaveBeenCalled();
  });

  it('returns a duplicate event result without applying it again', async () => {
    applyBillerCallback.mockResolvedValue({
      ...appliedResult,
      disposition: 'IGNORED',
      reason: 'DUPLICATE',
    });

    await expect(service.apply(callback)).resolves.toMatchObject({
      disposition: 'IGNORED',
      reason: 'DUPLICATE',
    });
    expect(applyBillerCallback).toHaveBeenCalledTimes(1);
  });
});
