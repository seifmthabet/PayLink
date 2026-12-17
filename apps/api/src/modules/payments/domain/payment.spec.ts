import { describe, expect, it } from 'vitest';
import type { PaymentStatus } from '@repo/contracts';
import { Money, type Clock } from '@repo/shared-kernel';

import { Payment, type PaymentProps } from './payment.js';
import { FINAL_STATUSES } from './payment-status.js';
import {
  PAYMENT_TRIGGERS,
  PaymentTrigger,
} from './payment-trigger.js';

class FixedClock implements Clock {
  constructor(private readonly instant: Date) {}

  now(): Date {
    return new Date(this.instant);
  }
}

const FIXED_NOW = new Date('2026-01-02T03:04:05.000Z');
const CREATED_AT = new Date('2026-01-01T00:00:00.000Z');

const props: PaymentProps = {
  id: 'payment-1',
  reference: 'PAY-1',
  customerId: 'customer-1',
  billerId: 'biller-1',
  amount: new Money('10.00', 'EGP'),
  fee: new Money('1.00', 'EGP'),
  commission: new Money('0.40', 'EGP'),
  total: new Money('11.00', 'EGP'),
};

function makePayment(
  status: PaymentStatus = 'INITIATED',
  clock: Clock = new FixedClock(FIXED_NOW),
): Payment {
  return Payment.rehydrate(
    {
      ...props,
      status,
      version: 0,
      failureReason: null,
      failureCode: null,
      billerFailureCode: null,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
      history: [],
    },
    clock,
  );
}

describe('Payment creation', () => {
  it('starts in INITIATED with version zero and no history', () => {
    const payment = Payment.create(props, new FixedClock(FIXED_NOW));

    expect(payment.status).toBe('INITIATED');
    expect(payment.version).toBe(0);
    expect(payment.history).toEqual([]);
    expect(payment.createdAt.toISOString()).toBe(FIXED_NOW.toISOString());
    expect(payment.updatedAt.toISOString()).toBe(FIXED_NOW.toISOString());
  });

  it('keeps serviceId optional for historical rows and preserves it in snapshots', () => {
    const legacy = Payment.create(props, new FixedClock(FIXED_NOW));
    expect(legacy.serviceId).toBeUndefined();
    expect(legacy.toSnapshot()).not.toHaveProperty('serviceId');

    const withService = Payment.create(
      { ...props, serviceId: '  service-1  ' },
      new FixedClock(FIXED_NOW),
    );
    expect(withService.serviceId).toBe('service-1');
    expect(withService.toSnapshot().serviceId).toBe('service-1');
  });

  it('defaults payingAccountId to customerId and preserves explicit payingAccountId and payingWalletId', () => {
    const customerPayment = Payment.create(props, new FixedClock(FIXED_NOW));
    expect(customerPayment.payingAccountId).toBe('customer-1');
    expect(customerPayment.payingWalletId).toBeUndefined();
    expect(customerPayment.toSnapshot().payingAccountId).toBe('customer-1');
    expect(customerPayment.toSnapshot()).not.toHaveProperty('payingWalletId');

    const agentPayment = Payment.create(
      {
        ...props,
        payingAccountId: '  agent-1  ',
        payingWalletId: '  wallet-agent-1  ',
        agentId: 'agent-1',
        agentWalletId: 'wallet-agent-1',
      },
      new FixedClock(FIXED_NOW),
    );
    expect(agentPayment.customerId).toBe('customer-1');
    expect(agentPayment.payingAccountId).toBe('agent-1');
    expect(agentPayment.payingWalletId).toBe('wallet-agent-1');
    expect(agentPayment.agentId).toBe('agent-1');
    expect(agentPayment.agentWalletId).toBe('wallet-agent-1');

    const rehydrated = Payment.rehydrate(
      agentPayment.toSnapshot(),
      new FixedClock(FIXED_NOW),
    );
    expect(rehydrated.payingAccountId).toBe('agent-1');
    expect(rehydrated.payingWalletId).toBe('wallet-agent-1');
  });
});

describe('Payment lifecycle', () => {
  it('follows the happy path to COMPLETED', () => {
    const payment = makePayment();

    expect(
      payment.apply(
        PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE,
      ).applied,
    ).toBe(true);
    expect(
      payment.apply(PaymentTrigger.REQUEST_SENT_TO_BILLER).applied,
    ).toBe(true);
    expect(payment.apply(PaymentTrigger.BILLER_CONFIRMED).applied).toBe(true);

    expect(payment.status).toBe('COMPLETED');
    expect(payment.version).toBe(3);
    expect(
      payment.history.map((entry) => [
        entry.fromStatus,
        entry.toStatus,
      ]),
    ).toEqual([
      ['INITIATED', 'FUNDS_HELD'],
      ['FUNDS_HELD', 'SENT_TO_BILLER'],
      ['SENT_TO_BILLER', 'COMPLETED'],
    ]);
  });

  it('rejects a payment when fraud fails or funds are insufficient', () => {
    const payment = makePayment();

    const result = payment.apply(
      PaymentTrigger.FRAUD_CHECK_FAILED_OR_FUNDS_INSUFFICIENT,
    );

    expect(result).toMatchObject({
      applied: true,
      fromStatus: 'INITIATED',
      toStatus: 'REJECTED',
    });
    expect(payment.status).toBe('REJECTED');
    expect(payment.version).toBe(1);
  });

  it('releases a failed hold once and reaches REFUNDED', () => {
    const payment = makePayment('SENT_TO_BILLER');

    payment.apply(PaymentTrigger.BILLER_REFUSED);
    payment.apply(PaymentTrigger.HOLD_RELEASED);

    expect(payment.status).toBe('REFUNDED');
    expect(payment.version).toBe(2);
    expect(payment.history).toHaveLength(2);
  });

  it('completes an UNKNOWN payment when the biller later confirms', () => {
    const payment = makePayment('SENT_TO_BILLER');

    payment.apply(PaymentTrigger.BILLER_TIMEOUT);
    payment.apply(PaymentTrigger.BILLER_LATER_CONFIRMED);

    expect(payment.status).toBe('COMPLETED');
    expect(payment.history.map((entry) => entry.toStatus)).toEqual([
      'UNKNOWN',
      'COMPLETED',
    ]);
  });

  it('fails then refunds an UNKNOWN payment when the biller later refuses', () => {
    const payment = makePayment('SENT_TO_BILLER');

    payment.apply(PaymentTrigger.BILLER_TIMEOUT);
    payment.apply(PaymentTrigger.BILLER_LATER_REFUSED_OR_NOT_FOUND);
    payment.apply(PaymentTrigger.HOLD_RELEASED);

    expect(payment.status).toBe('REFUNDED');
    expect(payment.history.map((entry) => entry.toStatus)).toEqual([
      'UNKNOWN',
      'FAILED',
      'REFUNDED',
    ]);
  });

  it('never refunds UNKNOWN directly', () => {
    const payment = makePayment('UNKNOWN');

    const result = payment.apply(PaymentTrigger.HOLD_RELEASED);

    expect(result).toMatchObject({
      applied: false,
      fromStatus: 'UNKNOWN',
      toStatus: 'UNKNOWN',
      reason: 'ILLEGAL_TRANSITION',
    });
    expect(payment.status).toBe('UNKNOWN');
    expect(payment.history).toHaveLength(0);
    expect(payment.version).toBe(0);
  });

  it('refuses every trigger in a final state', () => {
    for (const status of FINAL_STATUSES) {
      const payment = makePayment(status);

      for (const trigger of PAYMENT_TRIGGERS) {
        const result = payment.apply(trigger);

        expect(result).toMatchObject({
          applied: false,
          fromStatus: status,
          toStatus: status,
          reason: 'FINAL_STATE',
        });
        expect(payment.status).toBe(status);
        expect(payment.history).toHaveLength(0);
        expect(payment.version).toBe(0);
      }
    }
  });

  it('does not release a REFUNDED hold twice', () => {
    const payment = makePayment('FAILED');

    expect(payment.apply(PaymentTrigger.HOLD_RELEASED).applied).toBe(true);
    const secondRelease = payment.apply(PaymentTrigger.HOLD_RELEASED);

    expect(secondRelease).toMatchObject({
      applied: false,
      reason: 'FINAL_STATE',
    });
    expect(payment.status).toBe('REFUNDED');
    expect(payment.history).toHaveLength(1);
  });
});

describe('Payment history', () => {
  it('writes one row per successful transition with clock time and note', () => {
    const clock = new FixedClock(FIXED_NOW);
    const payment = Payment.create(props, clock);

    const result = payment.apply(
      PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE,
      { note: 'fraud checks passed' },
    );

    expect(result.applied).toBe(true);
    if (result.applied) {
      expect(result.historyEntry).toEqual({
        paymentId: 'payment-1',
        fromStatus: 'INITIATED',
        toStatus: 'FUNDS_HELD',
        trigger: PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE,
        note: 'fraud checks passed',
        version: 1,
        occurredAt: FIXED_NOW,
      });
    }

    expect(payment.updatedAt.toISOString()).toBe(FIXED_NOW.toISOString());
    expect(payment.history).toHaveLength(1);
  });

  it('records the actor and a frozen copy of the transition metadata', () => {
    const payment = Payment.create(props, new FixedClock(FIXED_NOW));
    const metadata: Record<string, unknown> = { source: 'CALLBACK' };

    const result = payment.apply(
      PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE,
      { actorId: '  callback-worker  ', metadata },
    );
    metadata.source = 'SYNC';

    expect(result).toMatchObject({
      applied: true,
      historyEntry: {
        actorId: 'callback-worker',
        metadata: { source: 'CALLBACK' },
      },
    });
  });

  it('does not write history for an illegal transition', () => {
    const payment = makePayment('INITIATED');
    const updatedAtBefore = payment.updatedAt;

    const result = payment.apply(PaymentTrigger.BILLER_CONFIRMED);

    expect(result).toMatchObject({
      applied: false,
      reason: 'ILLEGAL_TRANSITION',
    });
    expect(payment.status).toBe('INITIATED');
    expect(payment.version).toBe(0);
    expect(payment.history).toHaveLength(0);
    expect(payment.updatedAt).toBe(updatedAtBefore);
  });

  it('returns a copy of the history array', () => {
    const payment = makePayment();
    payment.apply(
      PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE,
    );

    const history = payment.history as unknown as unknown[];
    history.length = 0;

    expect(payment.history).toHaveLength(1);
  });
});

describe('Payment outcome details', () => {
  it('keeps the failure reason through the release transition', () => {
    const payment = makePayment('SENT_TO_BILLER');

    payment.apply(PaymentTrigger.BILLER_REFUSED, {
      failureReason: 'biller refused the account',
    });
    payment.apply(PaymentTrigger.HOLD_RELEASED);

    expect(payment.status).toBe('REFUNDED');
    expect(payment.failureReason).toBe('biller refused the account');
  });

  it('clears the failure reason and records the biller reference on success', () => {
    const payment = makePayment('UNKNOWN');
    payment.apply(PaymentTrigger.BILLER_LATER_REFUSED_OR_NOT_FOUND, {
      failureReason: 'not found yet',
    });

    payment.apply(PaymentTrigger.HOLD_RELEASED);

    const recovered = makePayment('UNKNOWN');
    recovered.apply(PaymentTrigger.BILLER_LATER_CONFIRMED, {
      billerReference: 'biller-ref-42',
    });

    expect(recovered.status).toBe('COMPLETED');
    expect(recovered.failureReason).toBeNull();
    expect(recovered.billerReference).toBe('biller-ref-42');
    expect(payment.failureReason).toBe('not found yet');
  });

  it('keeps failure code and raw biller code through release and clears them on completion', () => {
    const payment = makePayment('SENT_TO_BILLER');

    payment.apply(PaymentTrigger.BILLER_REFUSED, {
      failureReason: 'That account is suspended at the biller.',
      failureCode: 'BILLER_ACCOUNT_SUSPENDED',
      billerFailureCode: 'AQ-106',
    });
    payment.apply(PaymentTrigger.HOLD_RELEASED);

    expect(payment.status).toBe('REFUNDED');
    expect(payment.failureCode).toBe('BILLER_ACCOUNT_SUSPENDED');
    expect(payment.billerFailureCode).toBe('AQ-106');
    expect(payment.toSnapshot()).toMatchObject({
      failureReason: 'That account is suspended at the biller.',
      failureCode: 'BILLER_ACCOUNT_SUSPENDED',
      billerFailureCode: 'AQ-106',
    });

    const recovered = Payment.rehydrate(
      {
        ...makePayment('UNKNOWN').toSnapshot(),
        failureReason: 'stale reason',
        failureCode: 'BILLER_REFUSED',
        billerFailureCode: 'AQ-199',
      },
      new FixedClock(FIXED_NOW),
    );
    recovered.apply(PaymentTrigger.BILLER_LATER_CONFIRMED);

    expect(recovered.failureReason).toBeNull();
    expect(recovered.failureCode).toBeNull();
    expect(recovered.billerFailureCode).toBeNull();
  });

  it('round-trips settlement metadata through a snapshot', () => {
    const payment = Payment.create(
      {
        ...props,
        agentId: 'agent-1',
        agentWalletId: 'wallet-agent-1',
        billAccountRef: 'meter-42',
        billerReference: 'biller-ref-1',
      },
      new FixedClock(FIXED_NOW),
    );

    const snapshot = payment.toSnapshot();

    expect(snapshot).toMatchObject({
      customerId: 'customer-1',
      billerId: 'biller-1',
      agentId: 'agent-1',
      agentWalletId: 'wallet-agent-1',
      billAccountRef: 'meter-42',
      billerReference: 'biller-ref-1',
      version: 0,
      failureReason: null,
      failureCode: null,
      billerFailureCode: null,
    });
  });
});
