import type { PaymentStatus } from '@repo/contracts';

import type { PaymentTrigger } from './payment-trigger.js';

/**
 * One immutable row in a payment's lifecycle history.
 *
 * This is the domain representation of a `payment_history` row; persistence
 * maps it to the database later.
 */
export interface PaymentHistoryEntry {
  readonly paymentId: string;
  readonly fromStatus: PaymentStatus;
  readonly toStatus: PaymentStatus;
  readonly trigger: PaymentTrigger;
  readonly note?: string;
  /** Payment version after the transition. Orders history deterministically. */
  readonly version: number;
  readonly occurredAt: Date;
}
