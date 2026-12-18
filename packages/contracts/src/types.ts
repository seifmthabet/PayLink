export type PaymentStatus =
  | "INITIATED"
  | "FUNDS_HELD"
  | "SENT_TO_BILLER"
  | "COMPLETED"
  | "FAILED"
  | "UNKNOWN"
  | "REJECTED"
  | "REFUNDED";

export type PaymentFailureCode =
  | "BILLER_REFUSED"
  | "BILLER_ACCOUNT_NOT_FOUND"
  | "BILLER_AMOUNT_REJECTED"
  | "BILLER_ACCOUNT_SUSPENDED"
  | "NOT_FOUND_AT_BILLER";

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
  reconciliation: "reconciliation.run",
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
  billerReference?: string;
}

export interface PaymentFailed {
  paymentId: string;
  reference: string;
  customerId: string;
  total: string;
  reason?: string;
  failureCode?: PaymentFailureCode;
  billerReference?: string;
}

export interface PaymentUnknown {
  paymentId: string;
  reference: string;
  customerId: string;
  total: string;
  reason?: string;
}

export interface ReconciliationRunJob {
  /** Business date (YYYY-MM-DD) to reconcile. */
  businessDate: string;
  /** Optional actor recorded in the reconciliation audit row. */
  actorId?: string;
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

export type PaymentOutcomeStatus = Extract<
  PaymentStatus,
  "COMPLETED" | "FAILED" | "UNKNOWN"
>;

/**
 * Where a biller outcome came from. All sources converge on the same handler;
 * the source only adds context to logs and audit rows.
 */
export type PaymentOutcomeSource =
  | "SYNC"
  | "CALLBACK"
  | "REQUERY"
  | "RECONCILIATION";

/**
 * Optional settlement details supplied by a callback or reconciliation file.
 * Missing values fall back to the amounts stored on the payment row.
 */
export interface PaymentOutcomeMetadata {
  billerId?: string;
  billAmount?: string;
  fee?: string;
  commission?: string;
  agentWalletId?: string;
  billerReference?: string;
}

export interface PaymentOutcome {
  paymentId: string;
  reference: string;
  status: PaymentOutcomeStatus;
  reason?: string;
  /** Stable customer-facing failure classification for FAILED outcomes. */
  failureCode?: PaymentFailureCode;
  /** Validated raw biller reason code, kept for support and audit only. */
  billerReasonCode?: string;
  /** Additive fields: existing producers may omit all of them. */
  source?: PaymentOutcomeSource;
  actorId?: string;
  metadata?: PaymentOutcomeMetadata;
}

export type PaymentOutcomeDisposition = "APPLIED" | "IGNORED" | "REJECTED";

export type PaymentOutcomeReason =
  | "COMPLETED"
  | "REFUNDED"
  | "DUPLICATE"
  | "FINAL_STATE"
  | "STILL_PENDING"
  | "ILLEGAL_TRANSITION"
  | "NOT_FOUND"
  | "VERSION_CONFLICT"
  | "SETTLEMENT_CONFLICT";

/**
 * Richer result exposed by `applyBillerOutcome`. `handleOutcome` keeps the
 * `PaymentOutcomePort` signature and only logs this result.
 */
export interface PaymentOutcomeResult {
  paymentId: string;
  reference: string;
  outcomeStatus: PaymentOutcomeStatus;
  disposition: PaymentOutcomeDisposition;
  reason: PaymentOutcomeReason;
  previousStatus?: PaymentStatus;
  currentStatus?: PaymentStatus;
  version?: number;
  appliedTransitions?: number;
}

export interface PaymentOutcomePort {
  handleOutcome(outcome: PaymentOutcome): Promise<void>;
}
