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

export interface EventPublisher {
  publish<T>(envelope: Envelope<T>): Promise<void>;
}

export interface ScheduleJobOptions {
  delayMs?: number;
  idempotencyKey?: string;
}

export interface JobScheduler {
  schedule<T>(
    queue: string,
    job: Envelope<T>,
    options?: ScheduleJobOptions,
  ): Promise<void>;
}

export type BillerResult =
  | { status: "COMPLETED"; billerReference?: string }
  | { status: "FAILED"; reason?: string }
  | { status: "UNKNOWN"; reason?: string };

export interface BillerPayRequest {
  paymentId: string;
  reference: string;
  customerId: string;
  billerId: string;
  total: string;
}

export interface BillerAdapter {
  pay(request: BillerPayRequest): Promise<BillerResult>;
  queryStatus?(reference: string): Promise<BillerResult>;
}

export interface PaymentOutcome {
  paymentId: string;
  reference: string;
  status: Extract<PaymentStatus, "COMPLETED" | "FAILED" | "UNKNOWN">;
  reason?: string;
}

export interface PaymentOutcomePort {
  handleOutcome(outcome: PaymentOutcome): Promise<void>;
}
