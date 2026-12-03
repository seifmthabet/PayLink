import type { PaymentStatus } from '@repo/contracts';

import { PaymentTrigger } from './payment-trigger.js';

export type PaymentTransitionTable = Readonly<
  Record<
    PaymentStatus,
    Readonly<Partial<Record<PaymentTrigger, PaymentStatus>>>
  >
>;

/**
 * The single source of truth for the payment lifecycle.
 *
 * Every row mirrors brief section 2.5. `UNKNOWN` deliberately has no
 * `HOLD_RELEASED` entry: an uncertain payment must first resolve to `FAILED`
 * before its hold can be released.
 */
export const PAYMENT_TRANSITIONS: PaymentTransitionTable = Object.freeze({
  INITIATED: Object.freeze({
    [PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE]: 'FUNDS_HELD',
    [PaymentTrigger.FRAUD_CHECK_FAILED_OR_FUNDS_INSUFFICIENT]: 'REJECTED',
  }),
  FUNDS_HELD: Object.freeze({
    [PaymentTrigger.REQUEST_SENT_TO_BILLER]: 'SENT_TO_BILLER',
  }),
  SENT_TO_BILLER: Object.freeze({
    [PaymentTrigger.BILLER_CONFIRMED]: 'COMPLETED',
    [PaymentTrigger.BILLER_REFUSED]: 'FAILED',
    [PaymentTrigger.BILLER_TIMEOUT]: 'UNKNOWN',
  }),
  UNKNOWN: Object.freeze({
    [PaymentTrigger.BILLER_LATER_CONFIRMED]: 'COMPLETED',
    [PaymentTrigger.BILLER_LATER_REFUSED_OR_NOT_FOUND]: 'FAILED',
  }),
  FAILED: Object.freeze({
    [PaymentTrigger.HOLD_RELEASED]: 'REFUNDED',
  }),
  COMPLETED: Object.freeze({}),
  REJECTED: Object.freeze({}),
  REFUNDED: Object.freeze({}),
});
