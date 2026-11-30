export type PaymentStatus =
  | "INITIATED"
  | "FUNDS_HELD"
  | "SENT_TO_BILLER"
  | "COMPLETED"
  | "FAILED"
  | "UNKNOWN"
  | "REJECTED"
  | "REFUNDED";

export type RejectionReason =
  | "DAILY_LIMIT"
  | "AMOUNT_LIMIT"
  | "ACCOUNT_BLOCKED"
  | "VELOCITY"
  | "INSUFFICIENT_FUNDS";

export const EXCHANGES = {
  events: "paylink.events",
  jobs: "paylink.jobs",
} as const;

export const QUEUES = {
  requery: "payment.requery",
  notification: "notification.payment",
} as const;

export interface Envelope<T> {
  messageId: string;
  type: string;
  version: number;
  occurredAt: string;
  payload: T;
}

export interface PaymentCompleted {
  paymentId: string;
  reference: string;
  customerId: string;
  total: string;
}
