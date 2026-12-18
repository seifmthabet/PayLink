import { Money, type Clock } from '@repo/shared-kernel';
import { describe, expect, it, vi } from 'vitest';

import { ExternalGatewayError } from '../../../common/errors/domain.error.js';
import type {
  CatalogInputValidationPort,
  PayableServiceView,
} from '../../biller-catalog/index.js';
import type {
  BillerAdapter,
  BillerPaymentResult,
} from '../../biller-integration/index.js';
import type { FeeCalculationService } from '../../fees/index.js';
import type {
  FraudAccountLimitPort,
  FraudPaymentEligibilityPort,
} from '../../fraud/index.js';
import type {
  IdempotencyService,
  PaymentCreationTransactionContext,
  PaymentCreationTransactionPort,
  RunIdempotentInput,
} from '../../payments/index.js';
import type {
  WalletHoldPort,
  WalletLedgerService,
} from '../../wallets/index.js';
import { CreatePaymentService } from './create-payment.service.js';
import type { PaymentRequeryScheduler } from './payment-requery.scheduler.js';

const NOW = new Date('2026-12-17T10:00:00.000Z');

const payableService: PayableServiceView = {
  serviceId: 'service-1',
  serviceCode: 'postpaid',
  serviceName: 'Electricity postpaid',
  category: 'ELECTRICITY',
  amountMode: 'fixed',
  minAmount: '5.00',
  maxAmount: '500.00',
  billerId: 'biller-1',
  billerCode: 'ELECTROCO',
  billerName: 'ElectroCo',
  inputFields: [
    {
      name: 'meterNumber',
      label: 'Meter number',
      type: 'string',
      required: true,
      validation: { pattern: '^\\d{8}$' },
    },
  ],
};

const PAID: BillerPaymentResult = {
  status: 'PAID',
  billerReference: 'ELC-BILL-1',
};

function createHarness(payResult: BillerPaymentResult = PAID) {
  const clock: Clock = { now: vi.fn(() => NOW) };
  const catalog = {
    validateInputs: vi.fn(),
    validateInputsByCode: vi.fn().mockResolvedValue(payableService),
  } as unknown as CatalogInputValidationPort;

  const adapter = {
    code: 'ELECTROCO',
    capabilities: { liveInquiry: true, asyncPayments: false },
    inquire: vi.fn().mockResolvedValue({
      status: 'FOUND',
      amountDue: new Money('350.00', 'EGP'),
      billRef: 'BILL-REF-1',
      customerName: 'Sensitive Customer',
    }),
    pay: vi.fn().mockResolvedValue(payResult),
    queryStatus: vi.fn(),
  } as unknown as BillerAdapter;
  const adapters = {
    forCode: vi.fn().mockReturnValue(adapter),
  };

  const fees = {
    calculate: vi.fn().mockResolvedValue({
      billerId: 'biller-1',
      amount: new Money('350.00', 'EGP'),
      baseFee: new Money('2.50', 'EGP'),
      effectiveFee: new Money('2.50', 'EGP'),
      // The quote's commission must never reach a customer payment.
      commission: new Money('1.00', 'EGP'),
      promotionId: null,
    }),
  } as unknown as FeeCalculationService;

  const wallets = {
    getWallet: vi.fn().mockResolvedValue({ id: 'wallet-1' }),
  } as unknown as Pick<WalletLedgerService, 'getWallet'>;

  const holdInputs: unknown[] = [];
  const holds: WalletHoldPort = {
    holdFunds: vi.fn(async (input) => {
      holdInputs.push(input);
      return {} as never;
    }),
    captureHold: vi.fn(),
    releaseHold: vi.fn(),
    getWalletBalances: vi.fn(),
  };

  const saved: Array<{
    version: number;
    status: string;
    expected: { version: number; status: string };
  }> = [];
  let createdPayment: unknown;
  const pendingResponses: Array<{
    response: { status: number; body: unknown };
  }> = [];
  const transaction: PaymentCreationTransactionPort = {
    run: vi.fn(async (work) => {
      const payments = {
        create: vi.fn(async (payment: unknown) => {
          createdPayment = payment;
        }),
        save: vi.fn(
          async (
            payment: { version: number; status: string },
            expected: { version: number; status: string },
          ) => {
            saved.push({
              version: payment.version,
              status: payment.status,
              expected,
            });
            return true;
          },
        ),
      };
      const context: PaymentCreationTransactionContext = {
        transaction: { tx: true },
        payments,
        idempotency: {
          savePendingResponse: vi.fn(async (binding) => {
            pendingResponses.push(binding);
          }),
        },
      };
      return work(context);
    }),
  };

  const outcomes = {
    recordTimeout: vi.fn().mockResolvedValue({
      paymentId: 'payment-1',
      reference: 'PAY-1',
      disposition: 'APPLIED',
      reason: 'UNKNOWN',
      previousStatus: 'SENT_TO_BILLER',
      currentStatus: 'UNKNOWN',
      version: 3,
    }),
    applyBillerOutcome: vi.fn().mockResolvedValue({
      paymentId: 'payment-1',
      reference: 'PAY-1',
      outcomeStatus: 'COMPLETED',
      disposition: 'APPLIED',
      reason: 'COMPLETED',
      currentStatus: 'COMPLETED',
      version: 3,
    }),
  };

  const idempotencyCalls: RunIdempotentInput[] = [];
  const idempotency = {
    run: vi.fn(async (input: RunIdempotentInput) => {
      idempotencyCalls.push(input);
      return input.handler();
    }),
    runTracked: vi.fn(async (input: RunIdempotentInput) => {
      idempotencyCalls.push(input);
      return { response: await input.handler(), replayed: false };
    }),
  } as unknown as IdempotencyService;

  const fraudEligibility = {
    evaluatePaymentAttempt: vi.fn().mockResolvedValue(undefined),
    isAccountBlocked: vi.fn().mockResolvedValue(null),
  } as unknown as FraudPaymentEligibilityPort;
  const fraudLimits = {
    reserve: vi.fn().mockResolvedValue({
      allowed: true,
      duplicate: false,
      usage: {
        usedAmount: new Money('0.00', 'EGP'),
        requestedAmount: new Money('352.50', 'EGP'),
        remainingAmount: new Money('5000.00', 'EGP'),
        maximumAmount: new Money('5000.00', 'EGP'),
      },
    }),
  } as unknown as FraudAccountLimitPort;
  const requery = {
    schedule: vi.fn().mockResolvedValue(undefined),
  } as unknown as PaymentRequeryScheduler;

  const service = new CreatePaymentService(
    catalog,
    adapters as never,
    fees,
    wallets,
    holds,
    transaction,
    outcomes,
    requery,
    idempotency,
    fraudEligibility,
    fraudLimits,
    clock,
  );

  return {
    service,
    catalog,
    adapter,
    adapters,
    fees,
    wallets,
    holds,
    transaction,
    outcomes,
    requery,
    pendingResponses,
    idempotency,
    idempotencyCalls,
    fraudEligibility,
    fraudLimits,
    holdInputs,
    saved,
    getCreatedPayment: () =>
      createdPayment as
        | {
            id: string;
            reference: string;
            status: string;
            version: number;
            amount: Money;
            fee: Money;
            commission: Money;
            total: Money;
            billAccountRef?: string;
          }
        | undefined,
  };
}

const input = {
  billerCode: 'ELECTROCO',
  serviceCode: 'postpaid',
  customerInputs: { meterNumber: '10000001' },
  inquiryId: '11111111-1111-4111-8111-111111111111',
};

describe('CreatePaymentService', () => {
  it('completes a PAID result with zero commission and a safe response', async () => {
    const harness = createHarness();

    const result = await harness.service.createPayment(
      'customer-1',
      input,
      'idem-1',
    );

    expect(result).toEqual({
      status: 200,
      replayed: false,
      body: {
        id: expect.any(String),
        reference: expect.any(String),
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        amount: '350.00',
        fee: '2.50',
        total: '352.50',
        currency: 'EGP',
        status: 'COMPLETED',
        billerReference: 'ELC-BILL-1',
      },
    });
    expect(harness.getCreatedPayment()).toMatchObject({
      status: 'SENT_TO_BILLER',
      version: 2,
      fee: new Money('2.50', 'EGP'),
      commission: new Money('0.00', 'EGP'),
      total: new Money('352.50', 'EGP'),
    });
    expect(harness.getCreatedPayment()?.billAccountRef).toBeUndefined();
    expect(harness.saved).toEqual([
      {
        version: 1,
        status: 'FUNDS_HELD',
        expected: { version: 0, status: 'INITIATED' },
      },
      {
        version: 2,
        status: 'SENT_TO_BILLER',
        expected: { version: 1, status: 'FUNDS_HELD' },
      },
    ]);
    expect(harness.holdInputs).toEqual([
      {
        paymentId: expect.any(String),
        walletId: 'wallet-1',
        amount: '352.50',
        actorId: 'customer-1',
        actorType: 'USER',
        correlationId: expect.any(String),
      },
    ]);
    expect(harness.adapter.pay).toHaveBeenCalledWith({
      reference: expect.any(String),
      inputs: { meterNumber: '10000001' },
      amount: new Money('350.00', 'EGP'),
      billRef: 'BILL-REF-1',
    });
    expect(harness.outcomes.applyBillerOutcome).toHaveBeenCalledWith({
      paymentId: expect.any(String),
      reference: expect.any(String),
      status: 'COMPLETED',
      source: 'SYNC',
      metadata: { billerReference: 'ELC-BILL-1' },
    });
    expect(
      harness.fraudEligibility.evaluatePaymentAttempt,
    ).toHaveBeenCalledWith('customer-1', 'idem-1');
    expect(harness.fraudLimits.reserve).toHaveBeenCalledWith({
      accountId: 'customer-1',
      paymentId: expect.any(String),
      amount: '352.50',
      transaction: { tx: true },
    });
  });

  it('hashes only semantic payment fields and ignores inquiryId', async () => {
    const harness = createHarness();

    await harness.service.createPayment('customer-1', input, 'same-key');
    await harness.service.createPayment(
      'customer-1',
      {
        ...input,
        inquiryId: '22222222-2222-4222-8222-222222222222',
      },
      'same-key',
    );

    expect(harness.idempotencyCalls).toHaveLength(2);
    expect(harness.idempotencyCalls[0]!.requestHash).toBe(
      harness.idempotencyCalls[1]!.requestHash,
    );
    expect(harness.idempotencyCalls[0]!.key).toBe('same-key');

    await harness.service.createPayment(
      'customer-1',
      { ...input, serviceCode: 'other' },
      'same-key',
    );
    expect(harness.idempotencyCalls[2]!.requestHash).not.toBe(
      harness.idempotencyCalls[0]!.requestHash,
    );
  });

  it('routes REFUSED through applyBillerOutcome(FAILED) and returns the OpenAPI refusal shape', async () => {
    const harness = createHarness({
      status: 'REFUSED',
      reasonCode: 'ACCOUNT_SUSPENDED',
      message: 'AquaCo says this account is suspended',
      billerReasonCode: 'AQ-106',
    });
    vi.mocked(harness.outcomes.applyBillerOutcome).mockResolvedValueOnce({
      paymentId: 'payment-1',
      reference: 'PAY-1',
      outcomeStatus: 'FAILED',
      disposition: 'APPLIED',
      reason: 'REFUNDED',
      currentStatus: 'REFUNDED',
      version: 4,
    });

    const result = await harness.service.createPayment(
      'customer-1',
      input,
      'idem-refused',
    );

    expect(harness.outcomes.applyBillerOutcome).toHaveBeenCalledWith({
      paymentId: expect.any(String),
      reference: expect.any(String),
      status: 'FAILED',
      reason: 'That account is suspended at the biller.',
      failureCode: 'BILLER_ACCOUNT_SUSPENDED',
      billerReasonCode: 'AQ-106',
      source: 'SYNC',
    });
    expect(result).toEqual({
      status: 422,
      replayed: false,
      body: {
        code: 'BILLER_ACCOUNT_SUSPENDED',
        message: 'That account is suspended at the biller.',
        timestamp: NOW.toISOString(),
        payment: {
          id: expect.any(String),
          reference: expect.any(String),
          billerCode: 'ELECTROCO',
          serviceCode: 'postpaid',
          amount: '350.00',
          fee: '2.50',
          total: '352.50',
          currency: 'EGP',
          status: 'REFUNDED',
          failureCode: 'BILLER_ACCOUNT_SUSPENDED',
          failureReason: 'That account is suspended at the biller.',
          billerReference: null,
        },
      },
    });
    expect(harness.transaction.run).toHaveBeenCalledTimes(1);
    expect(harness.adapter.pay).toHaveBeenCalledTimes(1);
  });

  it('returns 202 SENT_TO_BILLER without completing or capturing when the biller accepts pending', async () => {
    const harness = createHarness({
      status: 'ACCEPTED_PENDING',
      billerReference: 'ELC-PENDING',
    });

    const result = await harness.service.createPayment(
      'customer-1',
      input,
      'idem-accepted-pending',
    );

    expect(result).toMatchObject({
      status: 202,
      replayed: false,
      body: {
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        amount: '350.00',
        fee: '2.50',
        total: '352.50',
        currency: 'EGP',
        status: 'SENT_TO_BILLER',
        billerReference: null,
      },
    });

    // Creation + hold already committed before the external call, but the
    // accepted-pending outcome never reaches the completion/capture path.
    expect(harness.transaction.run).toHaveBeenCalledTimes(1);
    expect(harness.saved).toEqual([
      {
        version: 1,
        status: 'FUNDS_HELD',
        expected: { version: 0, status: 'INITIATED' },
      },
      {
        version: 2,
        status: 'SENT_TO_BILLER',
        expected: { version: 1, status: 'FUNDS_HELD' },
      },
    ]);
    expect(harness.outcomes.applyBillerOutcome).not.toHaveBeenCalled();
    expect(harness.adapter.pay).toHaveBeenCalledTimes(1);
    expect(harness.getCreatedPayment()?.status).toBe('SENT_TO_BILLER');
    expect(harness.getCreatedPayment()?.version).toBe(2);
  });

  it('does not report a refusal as refunded when the outcome handler rejects it', async () => {
    const harness = createHarness({
      status: 'REFUSED',
      reasonCode: 'REJECTED_BY_BILLER',
      message: 'Rejected',
    });
    vi.mocked(harness.outcomes.applyBillerOutcome).mockResolvedValueOnce({
      paymentId: 'payment-1',
      reference: 'PAY-1',
      outcomeStatus: 'FAILED',
      disposition: 'REJECTED',
      reason: 'ILLEGAL_TRANSITION',
    });

    await expect(
      harness.service.createPayment('customer-1', input, 'idem-refused-rejected'),
    ).rejects.toThrow(/refusal was not applied/i);
  });

  it('records TIMEOUT as UNKNOWN with 202 and never completes or captures', async () => {
    const harness = createHarness({ status: 'TIMEOUT' });

    const result = await harness.service.createPayment(
      'customer-1',
      input,
      'idem-timeout',
    );

    expect(result).toEqual({
      status: 202,
      replayed: false,
      body: {
        id: expect.any(String),
        reference: expect.any(String),
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        amount: '350.00',
        fee: '2.50',
        total: '352.50',
        currency: 'EGP',
        status: 'UNKNOWN',
        billerReference: null,
      },
    });
    expect(harness.outcomes.recordTimeout).toHaveBeenCalledWith({
      paymentId: expect.any(String),
      reference: expect.any(String),
    });
    expect(harness.outcomes.applyBillerOutcome).not.toHaveBeenCalled();
    expect(harness.holds.captureHold).not.toHaveBeenCalled();
    expect(harness.holds.releaseHold).not.toHaveBeenCalled();
    expect(harness.requery.schedule).toHaveBeenCalledTimes(1);
    expect(harness.requery.schedule).toHaveBeenCalledWith({
      id: expect.any(String),
      reference: expect.any(String),
    });
    expect(harness.idempotencyCalls).toHaveLength(1);
    expect(harness.pendingResponses).toEqual([
      expect.objectContaining({
        userId: 'customer-1',
        key: 'idem-timeout',
        requestHash: harness.idempotencyCalls[0]!.requestHash,
        response: { status: 202, body: result.body },
      }),
    ]);
  });

  it('pays an open-amount service from the customer amount without a biller inquiry', async () => {
    const harness = createHarness();
    vi.mocked(harness.catalog.validateInputsByCode).mockResolvedValue({
      ...payableService,
      serviceCode: 'airtime',
      billerCode: 'TOPUPNET',
      amountMode: 'open',
    });
    vi.mocked(harness.adapter.inquire).mockClear();

    const result = await harness.service.createPayment(
      'customer-1',
      {
        billerCode: 'TOPUPNET',
        serviceCode: 'airtime',
        customerInputs: { msisdn: '01012345678' },
        amount: '199.99',
      },
      'idem-open',
    );

    expect(result.status).toBe(200);
    expect(harness.adapter.inquire).not.toHaveBeenCalled();
    expect(harness.getCreatedPayment()?.amount.toFixed(2)).toBe('199.99');
    expect(harness.adapter.pay).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: expect.objectContaining({ amount: '199.99' }),
      }),
    );
    expect(harness.holds.holdFunds).toHaveBeenCalledWith(
      expect.objectContaining({ amount: '202.49' }),
      expect.anything(),
    );
  });

  it('requires an amount for open services and rejects an amount for fixed services', async () => {
    const openHarness = createHarness();
    vi.mocked(openHarness.catalog.validateInputsByCode).mockResolvedValue({
      ...payableService,
      serviceCode: 'airtime',
      billerCode: 'TOPUPNET',
      amountMode: 'open',
    });
    await expect(
      openHarness.service.createPayment(
        'customer-1',
        {
          billerCode: 'TOPUPNET',
          serviceCode: 'airtime',
          customerInputs: { msisdn: '01012345678' },
        },
        'idem-open-missing',
      ),
    ).rejects.toMatchObject({
      code: 'PAYMENT_AMOUNT_REQUIRED',
    });

    const fixedHarness = createHarness();
    await expect(
      fixedHarness.service.createPayment(
        'customer-1',
        { ...input, amount: '100.00' },
        'idem-fixed-amount',
      ),
    ).rejects.toMatchObject({
      code: 'PAYMENT_AMOUNT_NOT_ALLOWED',
    });
  });

  it('does not schedule another re-query when the timeout was already recorded', async () => {
    const harness = createHarness({ status: 'TIMEOUT' });
    vi.mocked(harness.outcomes.recordTimeout).mockResolvedValueOnce({
      paymentId: 'payment-1',
      reference: 'PAY-1',
      disposition: 'IGNORED',
      reason: 'ALREADY_UNKNOWN',
      currentStatus: 'UNKNOWN',
    });

    const result = await harness.service.createPayment(
      'customer-1',
      input,
      'idem-timeout-already-unknown',
    );

    expect(result.status).toBe(202);
    expect(harness.requery.schedule).not.toHaveBeenCalled();
  });
});
