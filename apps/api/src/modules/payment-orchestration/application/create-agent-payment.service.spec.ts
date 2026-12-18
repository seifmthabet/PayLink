import { Money, type Clock } from '@repo/shared-kernel';
import { describe, expect, it, vi } from 'vitest';

import {
  ConflictDomainError,
  EntityNotFoundError,
  ForbiddenDomainError,
} from '../../../common/errors/domain.error.js';
import type { AgentCustomerAuthorizationPort } from '../../accounts/index.js';
import type {
  CatalogInputValidationPort,
  PayableServiceView,
} from '../../biller-catalog/index.js';
import type {
  BillerAdapter,
  BillerPaymentResult,
} from '../../biller-integration/index.js';
import type { FeeCalculationService } from '../../fees/index.js';
import type { FraudAccountLimitPort } from '../../fraud/index.js';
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
import { CreateAgentPaymentService } from './create-agent-payment.service.js';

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

function createHarness(options?: {
  payResult?: BillerPaymentResult;
  walletType?: 'AGENT' | 'CUSTOMER';
  walletMissing?: boolean;
  fee?: string;
  commission?: string;
}) {
  const clock: Clock = { now: vi.fn(() => NOW) };
  const auth: AgentCustomerAuthorizationPort = {
    authorizeAgentPayment: vi.fn().mockResolvedValue({
      agentId: 'agent-1',
      agentVerificationLevel: 'verified',
      customerId: 'customer-1',
    }),
  };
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
      customerName: 'Sensitive Customer Name',
    }),
    pay: vi.fn().mockResolvedValue(
      options?.payResult ?? {
        status: 'PAID',
        billerReference: 'ELC-AGENT-1',
      },
    ),
    queryStatus: vi.fn(),
  } as unknown as BillerAdapter;

  const adapters = { forCode: vi.fn().mockReturnValue(adapter) };
  const fees = {
    calculate: vi.fn().mockResolvedValue({
      billerId: 'biller-1',
      amount: new Money('350.00', 'EGP'),
      baseFee: new Money(options?.fee ?? '2.50', 'EGP'),
      effectiveFee: new Money(options?.fee ?? '2.50', 'EGP'),
      commission: new Money(options?.commission ?? '1.00', 'EGP'),
      promotionId: null,
    }),
  } as unknown as FeeCalculationService;

  const wallets = {
    getWallet: options?.walletMissing
      ? vi
          .fn()
          .mockRejectedValue(
            new EntityNotFoundError('Wallet not found.', 'WALLET_NOT_FOUND'),
          )
      : vi.fn().mockResolvedValue({
          id: 'wallet-agent-1',
          accountId: 'agent-1',
          systemKey: null,
          walletType: options?.walletType ?? 'AGENT',
          currency: 'EGP',
          createdAt: NOW,
        }),
  } as unknown as Pick<WalletLedgerService, 'getWallet'>;

  const accountLimits: FraudAccountLimitPort = {
    reserve: vi.fn().mockResolvedValue({
      allowed: true,
      duplicate: false,
      usage: {
        usedAmount: new Money('0.00', 'EGP'),
        requestedAmount: new Money('350.00', 'EGP'),
        remainingAmount: new Money('30000.00', 'EGP'),
        maximumAmount: new Money('30000.00', 'EGP'),
      },
    }),
  };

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

  let createdPayment: Record<string, unknown> | undefined;
  const pendingResponses: Array<{
    response: { status: number; body: unknown };
  }> = [];
  const auditEvents: Array<Record<string, unknown>> = [];
  const transaction: PaymentCreationTransactionPort = {
    run: vi.fn(async (work) => {
      const context: PaymentCreationTransactionContext = {
        transaction: { tx: true },
        payments: {
          create: vi.fn(async (payment: unknown) => {
            createdPayment = payment as Record<string, unknown>;
          }),
          save: vi.fn().mockResolvedValue(true),
        },
        idempotency: {
          savePendingResponse: vi.fn(async (binding) => {
            pendingResponses.push(binding);
          }),
        },
        audit: {
          record: vi.fn(async (event) => {
            auditEvents.push(event as unknown as Record<string, unknown>);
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
    applyBillerOutcome: vi
      .fn()
      .mockImplementation(async (outcome: { status: string }) => ({
        paymentId: 'payment-1',
        reference: 'PAY-1',
        outcomeStatus: outcome.status,
        disposition: 'APPLIED',
        reason: outcome.status === 'COMPLETED' ? 'COMPLETED' : 'REFUNDED',
        currentStatus:
          outcome.status === 'COMPLETED' ? 'COMPLETED' : 'REFUNDED',
        version: 3,
      })),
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

  const requery = {
    schedule: vi.fn().mockResolvedValue(undefined),
  };

  const service = new CreateAgentPaymentService(
    auth,
    catalog,
    adapters as never,
    fees,
    wallets,
    accountLimits,
    holds,
    transaction,
    outcomes,
    requery as never,
    idempotency,
    clock,
  );

  return {
    service,
    auth,
    wallets,
    accountLimits,
    holds,
    holdInputs,
    transaction,
    outcomes,
    pendingResponses,
    auditEvents,
    idempotencyCalls,
    adapter,
    getCreatedPayment: () => createdPayment,
  };
}

const input = {
  customerId: 'customer-1',
  billerCode: 'ELECTROCO',
  serviceCode: 'postpaid',
  customerInputs: { meterNumber: '10000001' },
  inquiryId: '11111111-1111-4111-8111-111111111111',
};

describe('CreateAgentPaymentService', () => {
  it('pays from agent AGENT wallet, reserves paying-account limits, and returns safe commission projection', async () => {
    const harness = createHarness();

    const result = await harness.service.createPayment(
      'agent-1',
      input,
      'agent-idem-1',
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
        commission: '1.00',
        total: '352.50',
        currency: 'EGP',
        status: 'COMPLETED',
        billerReference: 'ELC-AGENT-1',
      },
    });
    expect(result.body).not.toHaveProperty('customerId');
    expect(result.body).not.toHaveProperty('agentWalletId');
    expect(result.body).not.toHaveProperty('payingWalletId');

    expect(harness.auth.authorizeAgentPayment).toHaveBeenCalledWith(
      'agent-1',
      'customer-1',
    );
    expect(harness.wallets.getWallet).toHaveBeenCalledWith('agent-1');
    expect(harness.wallets.getWallet).not.toHaveBeenCalledWith('customer-1');

    expect(harness.accountLimits.reserve).toHaveBeenCalledWith({
      accountId: 'agent-1',
      paymentId: expect.any(String),
      amount: '350.00',
      transaction: { tx: true },
    });

    expect(harness.holdInputs).toEqual([
      expect.objectContaining({
        walletId: 'wallet-agent-1',
        amount: '352.50',
        actorId: 'agent-1',
        actorType: 'USER',
      }),
    ]);

    expect(harness.getCreatedPayment()).toMatchObject({
      customerId: 'customer-1',
      agentId: 'agent-1',
      payingAccountId: 'agent-1',
      payingWalletId: 'wallet-agent-1',
      agentWalletId: 'wallet-agent-1',
      commission: new Money('1.00', 'EGP'),
      total: new Money('352.50', 'EGP'),
      status: 'SENT_TO_BILLER',
    });

    expect(harness.auditEvents).toEqual([
      expect.objectContaining({
        action: 'payment.agent_initiated',
        entityType: 'payment',
        actorId: 'agent-1',
        actorType: 'USER',
        details: expect.objectContaining({
          payingAccountId: 'agent-1',
          amount: '350.00',
          fee: '2.50',
          total: '352.50',
        }),
      }),
    ]);
    expect(harness.outcomes.applyBillerOutcome).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'COMPLETED',
        source: 'SYNC',
        metadata: { billerReference: 'ELC-AGENT-1' },
      }),
    );
  });

  it('rejects missing agent wallet pre-hold and never reserves limits or calls biller', async () => {
    const harness = createHarness({ walletMissing: true });

    await expect(
      harness.service.createPayment('agent-1', input, 'idem-missing-wallet'),
    ).rejects.toMatchObject({
      code: 'AGENT_WALLET_NOT_FOUND',
      kind: 'NOT_FOUND',
    });
    expect(harness.transaction.run).not.toHaveBeenCalled();
    expect(harness.accountLimits.reserve).not.toHaveBeenCalled();
    expect(harness.holds.holdFunds).not.toHaveBeenCalled();
    expect(harness.adapter.pay).not.toHaveBeenCalled();
  });

  it('rejects non-AGENT wallet pre-hold with 422 AGENT_WALLET_REQUIRED', async () => {
    const harness = createHarness({ walletType: 'CUSTOMER' });

    await expect(
      harness.service.createPayment('agent-1', input, 'idem-wrong-wallet'),
    ).rejects.toMatchObject({
      code: 'AGENT_WALLET_REQUIRED',
      kind: 'VALIDATION',
    });
    expect(harness.transaction.run).not.toHaveBeenCalled();
    expect(harness.accountLimits.reserve).not.toHaveBeenCalled();
    expect(harness.holds.holdFunds).not.toHaveBeenCalled();
    expect(harness.adapter.pay).not.toHaveBeenCalled();
  });

  it('propagates authorization denial before wallet resolution, hold, or biller call', async () => {
    const harness = createHarness();
    vi.mocked(harness.auth.authorizeAgentPayment).mockRejectedValueOnce(
      new ForbiddenDomainError('Blocked', 'ACCOUNT_BLOCKED'),
    );

    await expect(
      harness.service.createPayment('agent-1', input, 'idem-blocked'),
    ).rejects.toThrow(ForbiddenDomainError);
    expect(harness.wallets.getWallet).not.toHaveBeenCalled();
    expect(harness.transaction.run).not.toHaveBeenCalled();
    expect(harness.adapter.pay).not.toHaveBeenCalled();
  });

  it('includes customerId in idempotency request hash and ignores inquiryId', async () => {
    const harness = createHarness();

    await harness.service.createPayment('agent-1', input, 'k1');
    await harness.service.createPayment(
      'agent-1',
      { ...input, inquiryId: '22222222-2222-4222-8222-222222222222' },
      'k1',
    );
    await harness.service.createPayment(
      'agent-1',
      { ...input, customerId: 'customer-2' },
      'k1',
    );

    expect(harness.idempotencyCalls[0]!.requestHash).toBe(
      harness.idempotencyCalls[1]!.requestHash,
    );
    expect(harness.idempotencyCalls[0]!.requestHash).not.toBe(
      harness.idempotencyCalls[2]!.requestHash,
    );
  });

  it('records TIMEOUT as UNKNOWN with 202 and zero posted commission', async () => {
    const harness = createHarness({ payResult: { status: 'TIMEOUT' } });

    const result = await harness.service.createPayment(
      'agent-1',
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
        commission: '0.00',
        total: '352.50',
        currency: 'EGP',
        status: 'UNKNOWN',
        billerReference: null,
      },
    });
    expect(harness.outcomes.recordTimeout).toHaveBeenCalledTimes(1);
    expect(harness.outcomes.applyBillerOutcome).not.toHaveBeenCalled();
  });

  it('routes REFUSED through applyBillerOutcome(FAILED) to release hold/limits without commission and returns 422', async () => {
    const harness = createHarness({
      payResult: {
        status: 'REFUSED',
        reasonCode: 'REJECTED_BY_BILLER',
        message: 'Meter suspended',
      },
    });

    const result = await harness.service.createPayment(
      'agent-1',
      input,
      'idem-refused',
    );

    expect(harness.outcomes.applyBillerOutcome).toHaveBeenCalledWith({
      paymentId: expect.any(String),
      reference: expect.any(String),
      status: 'FAILED',
      source: 'SYNC',
      reason: 'The biller refused this payment.',
      failureCode: 'BILLER_REFUSED',
    });
    expect(result).toEqual({
      status: 422,
      replayed: false,
      body: {
        code: 'BILLER_REFUSED',
        message: 'The biller refused this payment.',
        timestamp: NOW.toISOString(),
        payment: {
          id: expect.any(String),
          reference: expect.any(String),
          billerCode: 'ELECTROCO',
          serviceCode: 'postpaid',
          amount: '350.00',
          fee: '2.50',
          commission: '0.00',
          total: '352.50',
          currency: 'EGP',
          status: 'REFUNDED',
          failureCode: 'BILLER_REFUSED',
          failureReason: 'The biller refused this payment.',
          billerReference: null,
        },
      },
    });
  });

  it('rejects limit exceedance inside creation transaction before holdFunds', async () => {
    const harness = createHarness();
    vi.mocked(harness.accountLimits.reserve).mockRejectedValueOnce(
      new ConflictDomainError('Daily limit exceeded', 'ACCOUNT_LIMIT_EXCEEDED'),
    );

    await expect(
      harness.service.createPayment('agent-1', input, 'idem-limit'),
    ).rejects.toThrow(ConflictDomainError);
    expect(harness.holds.holdFunds).not.toHaveBeenCalled();
    expect(harness.adapter.pay).not.toHaveBeenCalled();
  });
});
