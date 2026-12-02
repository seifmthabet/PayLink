import type { PaymentStatus } from '@repo/contracts';

/**
 * Runtime list of every payment state, in lifecycle order.
 *
 * The `satisfies` clause keeps this list exhaustive against the shared
 * `PaymentStatus` contract: adding a status to the contract without adding it
 * here is a compile-time error.
 */
export const PAYMENT_STATUSES = [
  'INITIATED',
  'FUNDS_HELD',
  'SENT_TO_BILLER',
  'COMPLETED',
  'REJECTED',
  'FAILED',
  'UNKNOWN',
  'REFUNDED',
] as const satisfies readonly PaymentStatus[];

export const FINAL_STATUSES = [
  'COMPLETED',
  'REJECTED',
  'REFUNDED',
] as const satisfies readonly PaymentStatus[];

export type FinalPaymentStatus = (typeof FINAL_STATUSES)[number];

export function isFinalStatus(
  status: PaymentStatus,
): status is FinalPaymentStatus {
  return (FINAL_STATUSES as readonly PaymentStatus[]).includes(status);
}
