import { describe, expect, it } from 'vitest';
import type { PaymentStatus } from '@repo/contracts';
import { Money, type Clock } from '@repo/shared-kernel';

import { Payment } from './payment.js';
import {
  FINAL_STATUSES,
  PAYMENT_STATUSES,
} from './payment-status.js';
import {
  PAYMENT_TRIGGERS,
  PaymentTrigger,
} from './payment-trigger.js';
import { PAYMENT_TRANSITIONS } from './payment-transition-table.js';

class FixedClock implements Clock {
  constructor(private readonly instant: Date) {}

  now(): Date {
    return new Date(this.instant);
  }
}

const FIXED_NOW = new Date('2026-01-02T03:04:05.000Z');
const clock = new FixedClock(FIXED_NOW);

type LegalTransition = readonly [
  PaymentStatus,
  PaymentTrigger,
  PaymentStatus,
];

/**
 * Independent copy of brief section 2.5. This must not import the
 * implementation table, otherwise the equality test would be tautological.
 */
const EXPECTED_LEGAL_TRANSITIONS: readonly LegalTransition[] = [
  [
    'INITIATED',
    PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE,
    'FUNDS_HELD',
  ],
  [
    'INITIATED',
    PaymentTrigger.FRAUD_CHECK_FAILED_OR_FUNDS_INSUFFICIENT,
    'REJECTED',
  ],
  ['FUNDS_HELD', PaymentTrigger.REQUEST_SENT_TO_BILLER, 'SENT_TO_BILLER'],
  ['SENT_TO_BILLER', PaymentTrigger.BILLER_CONFIRMED, 'COMPLETED'],
  ['SENT_TO_BILLER', PaymentTrigger.BILLER_REFUSED, 'FAILED'],
  ['SENT_TO_BILLER', PaymentTrigger.BILLER_TIMEOUT, 'UNKNOWN'],
  ['UNKNOWN', PaymentTrigger.BILLER_LATER_CONFIRMED, 'COMPLETED'],
  ['UNKNOWN', PaymentTrigger.BILLER_LATER_REFUSED_OR_NOT_FOUND, 'FAILED'],
  ['FAILED', PaymentTrigger.HOLD_RELEASED, 'REFUNDED'],
];

function transitionKey(
  from: PaymentStatus,
  trigger: PaymentTrigger,
): string {
  return `${from}:${trigger}`;
}

const expectedByKey = new Map<string, PaymentStatus>(
  EXPECTED_LEGAL_TRANSITIONS.map(([from, trigger, to]) => [
    transitionKey(from, trigger),
    to,
  ]),
);

function actualLegalTransitions(): LegalTransition[] {
  return PAYMENT_STATUSES.flatMap((from) =>
    PAYMENT_TRIGGERS.flatMap((trigger) => {
      const to = PAYMENT_TRANSITIONS[from][trigger];
      return to ? ([[from, trigger, to]] as LegalTransition[]) : [];
    }),
  );
}

function makePayment(status: PaymentStatus): Payment {
  return Payment.rehydrate(
    {
      id: 'payment-1',
      reference: 'PAY-1',
      customerId: 'customer-1',
      billerId: 'biller-1',
      amount: new Money('10.00', 'EGP'),
      fee: new Money('1.00', 'EGP'),
      commission: new Money('0.40', 'EGP'),
      total: new Money('11.00', 'EGP'),
      status,
      version: 0,
      failureReason: null,
      failureCode: null,
      billerFailureCode: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      history: [],
    },
    clock,
  );
}

describe('payment transition table', () => {
  it('matches brief section 2.5 exactly', () => {
    const actual = actualLegalTransitions();

    expect(actual).toHaveLength(EXPECTED_LEGAL_TRANSITIONS.length);
    expect(
      new Set(
        actual.map(
          ([from, trigger, to]) => `${transitionKey(from, trigger)}->${to}`,
        ),
      ),
    ).toEqual(
      new Set(
        EXPECTED_LEGAL_TRANSITIONS.map(
          ([from, trigger, to]) => `${transitionKey(from, trigger)}->${to}`,
        ),
      ),
    );
  });

  it('never allows UNKNOWN to move directly to REFUNDED', () => {
    expect(PAYMENT_TRANSITIONS.UNKNOWN.HOLD_RELEASED).toBeUndefined();
  });
});

describe('every state x every trigger', () => {
  for (const status of PAYMENT_STATUSES) {
    for (const trigger of PAYMENT_TRIGGERS) {
      const expectedTo = expectedByKey.get(transitionKey(status, trigger));

      it(`${status} + ${trigger} -> ${expectedTo ?? 'refused'}`, () => {
        const payment = makePayment(status);
        const result = payment.apply(trigger);

        if (expectedTo) {
          expect(result).toMatchObject({
            applied: true,
            fromStatus: status,
            toStatus: expectedTo,
            trigger,
          });
          expect(payment.status).toBe(expectedTo);
          expect(payment.version).toBe(1);
          expect(payment.history).toHaveLength(1);
          expect(payment.history[0]).toMatchObject({
            fromStatus: status,
            toStatus: expectedTo,
            trigger,
          });
          return;
        }

        expect(result).toMatchObject({
          applied: false,
          fromStatus: status,
          toStatus: status,
          trigger,
        });
        expect(payment.status).toBe(status);
        expect(payment.version).toBe(0);
        expect(payment.history).toHaveLength(0);

        if ((FINAL_STATUSES as readonly PaymentStatus[]).includes(status)) {
          expect(result).toMatchObject({ reason: 'FINAL_STATE' });
        } else {
          expect(result).toMatchObject({ reason: 'ILLEGAL_TRANSITION' });
        }
      });
    }
  }
});
