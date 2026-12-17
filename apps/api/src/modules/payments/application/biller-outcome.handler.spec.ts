import type { Envelope, PaymentOutcome, PaymentStatus } from '@repo/contracts';
import { Money, type Clock } from '@repo/shared-kernel';
import { describe, expect, it } from 'vitest';

import { ConflictDomainError } from '../../../common/errors/domain.error.js';
import type {
  CaptureHoldInput,
  HoldView,
  ReleaseHoldInput,
  WalletHoldTransaction,
} from '../../wallets/index.js';
import {
  Payment,
  type PaymentProps,
  type PaymentSnapshot,
} from '../domain/payment.js';
import { PaymentTrigger } from '../domain/payment-trigger.js';
import { BillerOutcomeHandler } from './biller-outcome.handler.js';
import type {
  BillerOutcomeLogger,
  BillerOutcomeSettlement,
  PaymentOutcomeRepository,
  PaymentOutcomeTransactionContext,
  PaymentOutcomeTransactionPort,
} from './biller-outcome.port.js';

class FixedClock implements Clock {
  constructor(private readonly instant: Date) {}

  now(): Date {
    return new Date(this.instant);
  }
}

const NOW = new Date('2026-12-07T10:00:00.000Z');
const clock = new FixedClock(NOW);

const props: PaymentProps = {
  id: 'payment-1',
  reference: 'PAY-1',
  customerId: 'customer-1',
  payingAccountId: 'agent-1',
  billerId: 'biller-1',
  amount: new Money('90.00', 'EGP'),
  fee: new Money('10.00', 'EGP'),
  commission: new Money('4.00', 'EGP'),
  total: new Money('100.00', 'EGP'),
  agentId: 'agent-1',
  agentWalletId: 'wallet-agent-1',
  billerReference: 'biller-ref-1',
};

class FakePaymentRepository implements PaymentOutcomeRepository {
  readonly records = new Map<string, PaymentSnapshot>();
  failNextSave = false;

  seed(payment: Payment): void {
    this.records.set(payment.id, payment.toSnapshot());
  }

  async findByIdForUpdate(id: string): Promise<Payment | null> {
    const snapshot = this.records.get(id);
    return snapshot ? Payment.rehydrate(snapshot, clock) : null;
  }

  async save(
    payment: Payment,
    expected: { readonly version: number; readonly status: PaymentStatus },
  ): Promise<boolean> {
    if (this.failNextSave) {
      this.failNextSave = false;
      return false;
    }

    const current = this.records.get(payment.id);
    if (
      !current ||
      current.version !== expected.version ||
      current.status !== expected.status
    ) {
      return false;
    }

    this.records.set(payment.id, payment.toSnapshot());
    return true;
  }
}

class FakeTransactions implements PaymentOutcomeTransactionPort {
  readonly repository = new FakePaymentRepository();
  readonly auditEvents: Array<Record<string, unknown>> = [];
  readonly envelopes: Array<{ envelope: Envelope<unknown>; tx: unknown }> = [];
  readonly callbackEventKeys = new Set<string>();
  runs = 0;

  async run<T>(
    work: (tx: PaymentOutcomeTransactionContext) => Promise<T>,
  ): Promise<T> {
    this.runs += 1;
    return work({
      transaction: `tx-${this.runs}`,
      payments: this.repository,
      callbackEvents: {
        claim: async (event) => {
          const key = `${event.billerCode}:${event.externalReference}:${event.status}`;
          if (this.callbackEventKeys.has(key)) return false;
          this.callbackEventKeys.add(key);
          return true;
        },
      },
      audit: {
        record: async (event) => {
          this.auditEvents.push(event as unknown as Record<string, unknown>);
        },
      },
      outbox: {
        enqueue: async (envelope, tx) => {
          this.envelopes.push({ envelope, tx });
        },
      },
    });
  }
}

class FakeSettlement implements BillerOutcomeSettlement {
  readonly captures: Array<{
    input: CaptureHoldInput;
    options: WalletHoldTransaction;
  }> = [];
  readonly releases: Array<{
    input: ReleaseHoldInput;
    options: WalletHoldTransaction;
  }> = [];
  failure: Error | undefined;

  async captureHold(
    input: CaptureHoldInput,
    options: WalletHoldTransaction,
  ): Promise<HoldView> {
    if (this.failure) throw this.failure;
    this.captures.push({ input, options });
    return holdView(input.paymentId);
  }

  async releaseHold(
    input: ReleaseHoldInput,
    options: WalletHoldTransaction,
  ): Promise<HoldView> {
    if (this.failure) throw this.failure;
    this.releases.push({ input, options });
    return holdView(input.paymentId);
  }
}

class FakeLogger implements BillerOutcomeLogger {
  readonly entries: Array<{
    level: 'info' | 'warn' | 'error';
    message: string;
    context: Record<string, unknown>;
  }> = [];

  info(message: string, context: Record<string, unknown>): void {
    this.entries.push({ level: 'info', message, context });
  }

  warn(message: string, context: Record<string, unknown>): void {
    this.entries.push({ level: 'warn', message, context });
  }

  error(message: string, context: Record<string, unknown>): void {
    this.entries.push({ level: 'error', message, context });
  }
}

function holdView(paymentId: string): HoldView {
  return {
    id: `hold-${paymentId}`,
    walletId: 'wallet-customer-1',
    paymentId,
    amount: '100.00',
    status: 'CAPTURED',
    createdAt: NOW,
    updatedAt: NOW,
    capturedAt: NOW,
    releasedAt: null,
  };
}

function makePayment(status: PaymentStatus): Payment {
  const payment = Payment.create({ ...props }, clock);

  if (status === 'REJECTED') {
    payment.apply(PaymentTrigger.FRAUD_CHECK_FAILED_OR_FUNDS_INSUFFICIENT);
    return payment;
  }

  if (status === 'INITIATED') {
    return payment;
  }

  payment.apply(PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE);

  if (status === 'FUNDS_HELD') {
    return payment;
  }

  payment.apply(PaymentTrigger.REQUEST_SENT_TO_BILLER);

  if (status === 'SENT_TO_BILLER') {
    return payment;
  }

  if (status === 'COMPLETED') {
    payment.apply(PaymentTrigger.BILLER_CONFIRMED);
    return payment;
  }

  if (status === 'UNKNOWN') {
    payment.apply(PaymentTrigger.BILLER_TIMEOUT);
    return payment;
  }

  if (status === 'FAILED') {
    payment.apply(PaymentTrigger.BILLER_REFUSED);
    return payment;
  }

  payment.apply(PaymentTrigger.BILLER_REFUSED);
  payment.apply(PaymentTrigger.HOLD_RELEASED);
  return payment;
}

function setup(status: PaymentStatus | null) {
  const transactions = new FakeTransactions();
  const settlement = new FakeSettlement();
  const logger = new FakeLogger();
  const handler = new BillerOutcomeHandler(
    transactions,
    settlement,
    logger,
    clock,
  );

  if (status !== null) {
    transactions.repository.seed(makePayment(status));
  }

  return {
    transactions,
    settlement,
    logger,
    handler,
  };
}

function outcome(
  status: PaymentOutcome['status'],
  overrides: Partial<PaymentOutcome> = {},
): PaymentOutcome {
  return {
    paymentId: 'payment-1',
    reference: 'PAY-1',
    status,
    ...overrides,
  };
}

describe('BillerOutcomeHandler', () => {
  it('captures the hold and completes a SENT_TO_BILLER payment', async () => {
    const { transactions, settlement, handler } = setup('SENT_TO_BILLER');

    const result = await handler.applyBillerOutcome(
      outcome('COMPLETED', {
        metadata: { billerReference: 'biller-ref-99' },
      }),
    );

    expect(result).toMatchObject({
      disposition: 'APPLIED',
      reason: 'COMPLETED',
      previousStatus: 'SENT_TO_BILLER',
      currentStatus: 'COMPLETED',
      version: 3,
      appliedTransitions: 1,
    });
    expect(settlement.captures).toHaveLength(1);
    expect(settlement.captures[0]).toMatchObject({
      input: {
        paymentId: 'payment-1',
        billAmount: '90.00',
        fee: '10.00',
        commission: '4.00',
        billerId: 'biller-1',
        agentWalletId: 'wallet-agent-1',
      },
      options: { transaction: 'tx-1' },
    });
    expect(transactions.envelopes).toHaveLength(1);
    expect(transactions.envelopes[0]?.envelope).toMatchObject({
      type: 'payment.completed',
      payload: {
        paymentId: 'payment-1',
        total: '100.00',
        billerReference: 'biller-ref-99',
      },
    });
    expect(transactions.auditEvents).toHaveLength(1);
    expect(transactions.repository.records.get('payment-1')).toMatchObject({
      status: 'COMPLETED',
      version: 3,
    });
  });

  it('recovers an UNKNOWN payment when the biller later confirms', async () => {
    const { settlement, handler } = setup('UNKNOWN');

    const result = await handler.applyBillerOutcome(outcome('COMPLETED'));

    expect(result).toMatchObject({
      disposition: 'APPLIED',
      previousStatus: 'UNKNOWN',
      currentStatus: 'COMPLETED',
    });
    expect(settlement.captures).toHaveLength(1);
  });

  it('fails and refunds a SENT_TO_BILLER payment in one transaction', async () => {
    const { transactions, settlement, handler } = setup('SENT_TO_BILLER');

    const result = await handler.applyBillerOutcome(
      outcome('FAILED', { reason: 'biller refused' }),
    );

    expect(result).toMatchObject({
      disposition: 'APPLIED',
      reason: 'REFUNDED',
      previousStatus: 'SENT_TO_BILLER',
      currentStatus: 'REFUNDED',
      appliedTransitions: 2,
    });
    expect(settlement.releases).toHaveLength(1);
    expect(settlement.releases[0]?.input).toMatchObject({
      paymentId: 'payment-1',
      reason: 'biller refused',
    });
    expect(transactions.envelopes[0]?.envelope).toMatchObject({
      type: 'payment.failed',
      payload: { reason: 'biller refused' },
    });
    const stored = transactions.repository.records.get('payment-1');
    expect(stored).toMatchObject({
      status: 'REFUNDED',
      failureReason: 'biller refused',
    });
    expect(stored?.history.slice(-2).map((entry) => entry.toStatus)).toEqual([
      'FAILED',
      'REFUNDED',
    ]);
  });

  it('persists failure code, raw biller code, history metadata, audit and outbox details', async () => {
    const { transactions, settlement, handler } = setup('SENT_TO_BILLER');

    await handler.applyBillerOutcome(
      outcome('FAILED', {
        reason: 'That account is suspended at the biller.',
        failureCode: 'BILLER_ACCOUNT_SUSPENDED',
        billerReasonCode: 'AQ-106',
        source: 'SYNC',
      }),
    );

    const stored = transactions.repository.records.get('payment-1');
    expect(stored).toMatchObject({
      status: 'REFUNDED',
      failureReason: 'That account is suspended at the biller.',
      failureCode: 'BILLER_ACCOUNT_SUSPENDED',
      billerFailureCode: 'AQ-106',
    });
    expect(stored?.history.slice(-2)).toMatchObject([
      {
        toStatus: 'FAILED',
        metadata: {
          source: 'SYNC',
          failureCode: 'BILLER_ACCOUNT_SUSPENDED',
        },
      },
      {
        toStatus: 'REFUNDED',
        metadata: {
          source: 'SYNC',
          failureCode: 'BILLER_ACCOUNT_SUSPENDED',
        },
      },
    ]);
    expect(transactions.auditEvents[0]).toMatchObject({
      details: {
        failureCode: 'BILLER_ACCOUNT_SUSPENDED',
        billerReasonCode: 'AQ-106',
        currentStatus: 'REFUNDED',
      },
    });
    expect(transactions.envelopes[0]?.envelope).toMatchObject({
      type: 'payment.failed',
      payload: {
        reason: 'That account is suspended at the biller.',
        failureCode: 'BILLER_ACCOUNT_SUSPENDED',
      },
    });
    expect(settlement.releases).toHaveLength(1);
  });

  it('defaults a missing failure code to BILLER_REFUSED', async () => {
    const { transactions, handler } = setup('SENT_TO_BILLER');

    await handler.applyBillerOutcome(outcome('FAILED', { reason: 'refused' }));

    expect(transactions.repository.records.get('payment-1')).toMatchObject({
      status: 'REFUNDED',
      failureCode: 'BILLER_REFUSED',
    });
  });

  it('records the outcome actor and allowlisted metadata on each transition', async () => {
    const { transactions, handler } = setup('SENT_TO_BILLER');

    await handler.applyBillerOutcome(
      outcome('FAILED', {
        reason: 'biller refused',
        source: 'CALLBACK',
        actorId: 'callback-worker',
        metadata: { billerReference: 'biller-ref-77', billAmount: '90.00' },
      }),
    );

    const history =
      transactions.repository.records.get('payment-1')?.history ?? [];

    expect(history.slice(-2)).toMatchObject([
      {
        toStatus: 'FAILED',
        actorId: 'callback-worker',
        metadata: { source: 'CALLBACK', billerReference: 'biller-ref-77' },
      },
      {
        toStatus: 'REFUNDED',
        actorId: 'callback-worker',
        metadata: { source: 'CALLBACK', billerReference: 'biller-ref-77' },
      },
    ]);
    // Settlement amounts stay on the payment row, never in history metadata.
    expect(history.at(-1)?.metadata).not.toHaveProperty('billAmount');
  });

  it('recovers an UNKNOWN payment when the biller later refuses', async () => {
    const { transactions, settlement, handler } = setup('UNKNOWN');

    const result = await handler.applyBillerOutcome(outcome('FAILED'));

    expect(result).toMatchObject({
      disposition: 'APPLIED',
      previousStatus: 'UNKNOWN',
      currentStatus: 'REFUNDED',
    });
    expect(settlement.releases).toHaveLength(1);
    expect(
      transactions.repository.records
        .get('payment-1')
        ?.history.slice(-3)
        .map((entry) => entry.toStatus),
    ).toEqual(['UNKNOWN', 'FAILED', 'REFUNDED']);
  });

  it('ignores a duplicate completion on a COMPLETED payment', async () => {
    const { transactions, settlement, handler } = setup('COMPLETED');

    const result = await handler.applyBillerOutcome(outcome('COMPLETED'));

    expect(result).toMatchObject({
      disposition: 'IGNORED',
      reason: 'DUPLICATE',
      currentStatus: 'COMPLETED',
    });
    expect(settlement.captures).toHaveLength(0);
    expect(transactions.envelopes).toHaveLength(0);
    expect(transactions.auditEvents).toHaveLength(0);
  });

  it('claims a callback identity atomically and logs repeated callback as a no-op', async () => {
    const { transactions, settlement, handler, logger } =
      setup('SENT_TO_BILLER');
    const callback = {
      billerCode: 'TESTBILLER',
      externalReference: 'TOPUP-1',
      status: 'COMPLETED',
      paymentId: 'payment-1',
    };
    const callbackOutcome = outcome('COMPLETED', {
      source: 'CALLBACK',
      metadata: { billerReference: 'TOPUP-1' },
    });

    const first = await handler.applyBillerCallback(callbackOutcome, callback);
    const second = await handler.applyBillerCallback(callbackOutcome, callback);

    expect(first).toMatchObject({ disposition: 'APPLIED' });
    expect(second).toMatchObject({
      disposition: 'IGNORED',
      reason: 'DUPLICATE',
    });
    expect(transactions.callbackEventKeys).toEqual(
      new Set(['TESTBILLER:TOPUP-1:COMPLETED']),
    );
    expect(settlement.captures).toHaveLength(1);
    expect(logger.entries.at(-1)).toMatchObject({
      level: 'warn',
      message: 'payment.outcome.ignored',
    });
  });

  it('ignores an outcome that conflicts with a different final state', async () => {
    const { handler } = setup('REFUNDED');

    const result = await handler.applyBillerOutcome(outcome('COMPLETED'));

    expect(result).toMatchObject({
      disposition: 'IGNORED',
      reason: 'FINAL_STATE',
      currentStatus: 'REFUNDED',
    });
  });

  it('treats an incoming UNKNOWN outcome as a no-op', async () => {
    const { transactions, handler } = setup(null);

    const result = await handler.applyBillerOutcome(outcome('UNKNOWN'));

    expect(result).toMatchObject({
      disposition: 'IGNORED',
      reason: 'STILL_PENDING',
    });
    expect(transactions.runs).toBe(0);
  });

  it('rejects a biller outcome on a durable FAILED row', async () => {
    const { transactions, settlement, handler } = setup('FAILED');

    const result = await handler.applyBillerOutcome(outcome('FAILED'));

    expect(result).toMatchObject({
      disposition: 'REJECTED',
      reason: 'ILLEGAL_TRANSITION',
      currentStatus: 'FAILED',
    });
    expect(settlement.releases).toHaveLength(0);
    expect(transactions.envelopes).toHaveLength(0);
  });

  it('rejects a missing payment without throwing', async () => {
    const { handler, logger } = setup(null);

    const result = await handler.applyBillerOutcome(outcome('COMPLETED'));

    expect(result).toMatchObject({
      disposition: 'REJECTED',
      reason: 'NOT_FOUND',
      paymentId: 'payment-1',
    });
    expect(logger.entries.at(-1)).toMatchObject({
      level: 'error',
      message: 'payment.outcome.rejected',
    });
  });

  it('rejects an illegal transition from INITIATED', async () => {
    const { handler } = setup('INITIATED');

    const result = await handler.applyBillerOutcome(outcome('COMPLETED'));

    expect(result).toMatchObject({
      disposition: 'REJECTED',
      reason: 'ILLEGAL_TRANSITION',
    });
  });

  it('rejects a save whose version or status guard does not match', async () => {
    const { transactions, settlement, handler } = setup('SENT_TO_BILLER');
    transactions.repository.failNextSave = true;

    const result = await handler.applyBillerOutcome(outcome('COMPLETED'));

    expect(result).toMatchObject({
      disposition: 'REJECTED',
      reason: 'VERSION_CONFLICT',
    });
    expect(settlement.captures).toHaveLength(0);
    expect(transactions.envelopes).toHaveLength(0);
  });

  it('rejects a settlement conflict and emits no event', async () => {
    const { transactions, settlement, handler } = setup('SENT_TO_BILLER');
    settlement.failure = new ConflictDomainError(
      'hold already released',
      'HOLD_ALREADY_RELEASED',
    );

    const result = await handler.applyBillerOutcome(outcome('COMPLETED'));

    expect(result).toMatchObject({
      disposition: 'REJECTED',
      reason: 'SETTLEMENT_CONFLICT',
    });
    expect(transactions.envelopes).toHaveLength(0);
    expect(transactions.auditEvents).toHaveLength(0);
  });

  it('implements handleOutcome by applying and logging the outcome', async () => {
    const { logger, handler } = setup('SENT_TO_BILLER');

    await expect(
      handler.handleOutcome(outcome('COMPLETED')),
    ).resolves.toBeUndefined();
    expect(logger.entries.at(-1)).toMatchObject({
      level: 'info',
      message: 'payment.outcome.applied',
    });
  });

  it('records a SENT_TO_BILLER timeout as UNKNOWN without settlement and enqueues one payment.unknown event', async () => {
    const { transactions, settlement, handler } = setup('SENT_TO_BILLER');

    const result = await handler.recordTimeout({
      paymentId: 'payment-1',
      reference: 'PAY-1',
    });

    expect(result).toEqual({
      paymentId: 'payment-1',
      reference: 'PAY-1',
      disposition: 'APPLIED',
      reason: 'UNKNOWN',
      previousStatus: 'SENT_TO_BILLER',
      currentStatus: 'UNKNOWN',
      version: 3,
    });
    expect(transactions.runs).toBe(1);
    expect(transactions.repository.records.get('payment-1')).toMatchObject({
      status: 'UNKNOWN',
      version: 3,
    });
    expect(transactions.envelopes).toHaveLength(1);
    expect(transactions.envelopes[0]?.envelope).toMatchObject({
      messageId: 'payment-unknown:payment-1',
      type: 'payment.unknown',
      version: 1,
      payload: {
        paymentId: 'payment-1',
        reference: 'PAY-1',
        customerId: 'customer-1',
        total: '100.00',
        reason: 'BILLER_TIMEOUT',
      },
    });
    expect(settlement.captures).toHaveLength(0);
    expect(settlement.releases).toHaveLength(0);
    expect(transactions.auditEvents).toEqual([
      expect.objectContaining({
        action: 'payment.outcome.applied',
        entityType: 'payment',
        entityId: 'payment-1',
        actorType: 'SYSTEM',
        details: expect.objectContaining({
          outcomeStatus: 'UNKNOWN',
          source: 'SYNC',
          previousStatus: 'SENT_TO_BILLER',
          currentStatus: 'UNKNOWN',
          version: 3,
          appliedTransitions: 1,
        }),
      }),
    ]);
  });

  it('treats recording a timeout for an already UNKNOWN payment as a no-op', async () => {
    const { transactions, settlement, handler } = setup('UNKNOWN');

    const result = await handler.recordTimeout({
      paymentId: 'payment-1',
      reference: 'PAY-1',
    });

    expect(result).toMatchObject({
      disposition: 'IGNORED',
      reason: 'ALREADY_UNKNOWN',
      currentStatus: 'UNKNOWN',
      version: 3,
    });
    expect(transactions.auditEvents).toHaveLength(0);
    expect(transactions.envelopes).toHaveLength(0);
    expect(settlement.captures).toHaveLength(0);
    expect(settlement.releases).toHaveLength(0);
  });

  it.each<PaymentStatus>(['COMPLETED', 'FAILED', 'REFUNDED'])(
    'never downgrades a %s payment to UNKNOWN',
    async (status) => {
      const { transactions, settlement, handler } = setup(status);

      const result = await handler.recordTimeout({
        paymentId: 'payment-1',
        reference: 'PAY-1',
      });

      expect(result).toMatchObject({
        disposition: 'REJECTED',
        reason: 'ILLEGAL_TRANSITION',
        currentStatus: status,
      });
      expect(transactions.auditEvents).toHaveLength(0);
      expect(settlement.captures).toHaveLength(0);
      expect(settlement.releases).toHaveLength(0);
    },
  );

  it('rejects a timeout for a missing payment', async () => {
    const { handler } = setup(null);

    const result = await handler.recordTimeout({
      paymentId: 'payment-1',
      reference: 'PAY-1',
    });

    expect(result).toMatchObject({
      disposition: 'REJECTED',
      reason: 'NOT_FOUND',
    });
  });

  it('rejects a timeout whose save loses its version guard', async () => {
    const { transactions, handler } = setup('SENT_TO_BILLER');
    transactions.repository.failNextSave = true;

    const result = await handler.recordTimeout({
      paymentId: 'payment-1',
      reference: 'PAY-1',
    });

    expect(result).toMatchObject({
      disposition: 'REJECTED',
      reason: 'VERSION_CONFLICT',
    });
    expect(transactions.auditEvents).toHaveLength(0);
  });
});
