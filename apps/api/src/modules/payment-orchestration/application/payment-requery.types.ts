export const PAYMENT_REQUERY_ATTEMPTS = 3;

/**
 * The payload of one delayed `payment.requery` job. Each attempt is scheduled
 * as its own message so the three TTL wait queues can dead-letter independently.
 */
export interface PaymentRequeryJob {
  readonly paymentId: string;
  readonly reference: string;
  readonly attempt: number;
}

export type PaymentRequeryStatus =
  | 'COMPLETED'
  | 'FAILED'
  | 'UNRESOLVED'
  | 'SKIPPED';

export interface PaymentRequeryResult {
  readonly status: PaymentRequeryStatus;
  readonly reason: string;
  readonly paymentId: string;
  readonly reference: string;
  readonly attempt: number;
}
