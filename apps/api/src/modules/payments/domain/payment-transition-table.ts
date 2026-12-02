import type { PaymentStatus } from '@repo/contracts';

import type { PaymentTrigger } from './payment-trigger.js';

export type PaymentTransitionTable = Readonly<
  Record<
    PaymentStatus,
    Readonly<Partial<Record<PaymentTrigger, PaymentStatus>>>
  >
>;

/**
 * Red-phase placeholder. The green implementation replaces this with the nine
 * transitions from brief section 2.5.
 */
export const PAYMENT_TRANSITIONS: PaymentTransitionTable = Object.freeze({
  INITIATED: Object.freeze({}),
  FUNDS_HELD: Object.freeze({}),
  SENT_TO_BILLER: Object.freeze({}),
  COMPLETED: Object.freeze({}),
  REJECTED: Object.freeze({}),
  FAILED: Object.freeze({}),
  UNKNOWN: Object.freeze({}),
  REFUNDED: Object.freeze({}),
});
