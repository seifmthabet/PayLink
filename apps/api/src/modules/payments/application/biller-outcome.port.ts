import type {
  PaymentOutcome,
  PaymentOutcomeResult,
  PaymentStatus,
} from '@repo/contracts';

import type { AuditPort } from '../../audit/index.js';
import type { OutboxTransaction, OutboxWriter } from '../../outbox/index.js';
import type {
  CaptureHoldInput,
  HoldView,
  ReleaseHoldInput,
  WalletHoldTransaction,
} from '../../wallets/index.js';
import type { Payment } from '../domain/payment.js';

export const PAYMENT_OUTCOME_HANDLER = Symbol('PAYMENT_OUTCOME_HANDLER');
export const PAYMENT_OUTCOME_TRANSACTION_PORT = Symbol(
  'PAYMENT_OUTCOME_TRANSACTION_PORT',
);
export const BILLER_OUTCOME_LOGGER = Symbol('BILLER_OUTCOME_LOGGER');

/**
 * The payment operations needed inside one outcome transaction. Implemented
 * by the Drizzle repository, which is always bound to the caller's transaction.
 */
export interface PaymentOutcomeRepository {
  findByIdForUpdate(id: string): Promise<Payment | null>;
  save(
    payment: Payment,
    expected: { readonly version: number; readonly status: PaymentStatus },
  ): Promise<boolean>;
}

export interface BillerCallbackEvent {
  readonly billerCode: string;
  readonly externalReference: string;
  readonly status: string;
  readonly paymentId: string;
}

export interface BillerCallbackEventRepository {
  /** Claims a callback identity, returning false when it was already handled. */
  claim(event: BillerCallbackEvent): Promise<boolean>;
}

/**
 * Adapters bound to the transaction that also owns the wallet, ledger, audit
 * and outbox writes. `transaction` stays opaque so the application layer
 * never imports Drizzle.
 */
export interface PaymentOutcomeTransactionContext {
  readonly transaction: OutboxTransaction;
  readonly payments: PaymentOutcomeRepository;
  readonly callbackEvents: BillerCallbackEventRepository;
  readonly audit: AuditPort;
  readonly outbox: OutboxWriter;
}

export interface PaymentOutcomeTransactionPort {
  run<T>(
    work: (tx: PaymentOutcomeTransactionContext) => Promise<T>,
  ): Promise<T>;
}

/**
 * The narrow wallet surface the outcome handler needs. `WalletHoldPort`
 * satisfies it structurally; keeping the port local prevents the payments
 * module from depending on unrelated wallet reads.
 */
export interface BillerOutcomeSettlement {
  captureHold(
    input: CaptureHoldInput,
    options: WalletHoldTransaction,
  ): Promise<HoldView>;
  releaseHold(
    input: ReleaseHoldInput,
    options: WalletHoldTransaction,
  ): Promise<HoldView>;
}

export interface BillerOutcomeLogger {
  info(message: string, context: Record<string, unknown>): void;
  warn(message: string, context: Record<string, unknown>): void;
  error(message: string, context: Record<string, unknown>): void;
}

export type ApplyBillerOutcome = (
  outcome: PaymentOutcome,
) => Promise<PaymentOutcomeResult>;

export interface PaymentTimeoutInput {
  readonly paymentId: string;
  readonly reference: string;
}

/**
 * Result of recording an uncertain biller outcome. Unlike
 * `PaymentOutcomeResult`, a timeout has no settlement reason or wallet effect.
 */
export interface PaymentTimeoutResult {
  readonly paymentId: string;
  readonly reference: string;
  readonly disposition: 'APPLIED' | 'IGNORED' | 'REJECTED';
  readonly reason:
    | 'UNKNOWN'
    | 'ALREADY_UNKNOWN'
    | 'NOT_FOUND'
    | 'ILLEGAL_TRANSITION'
    | 'VERSION_CONFLICT';
  readonly previousStatus?: PaymentStatus;
  readonly currentStatus?: PaymentStatus;
  readonly version?: number;
}

export interface BillerTimeoutRecorder {
  recordTimeout(input: PaymentTimeoutInput): Promise<PaymentTimeoutResult>;
}

export const PAYMENT_LIMIT_SETTLEMENT_REGISTRY = Symbol(
  'PAYMENT_LIMIT_SETTLEMENT_REGISTRY',
);

export interface PaymentLimitSettlementPort {
  finalize(
    input: {
      readonly accountId: string;
      readonly paymentId: string;
      readonly amount: string;
    },
    options?: {
      readonly transaction?: unknown;
      readonly ignoreMissing?: boolean;
    },
  ): Promise<void>;
  release(
    input: {
      readonly accountId: string;
      readonly paymentId: string;
      readonly amount: string;
      readonly reason?: string;
    },
    options?: {
      readonly transaction?: unknown;
      readonly ignoreMissing?: boolean;
    },
  ): Promise<void>;
}

export interface PaymentLimitSettlementRegistrar {
  register(port: PaymentLimitSettlementPort): void;
}
