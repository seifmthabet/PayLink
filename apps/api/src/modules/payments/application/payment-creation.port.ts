import type { PaymentStatus } from '@repo/contracts';

import type { AuditPort } from '../../audit/index.js';
import type { Payment } from '../domain/payment.js';
import type { StoredResponse } from './idempotency-store.port.js';

export const PAYMENT_CREATION_TRANSACTION_PORT = Symbol(
  'PAYMENT_CREATION_TRANSACTION_PORT',
);

/**
 * The payment operations available inside the creation transaction.
 * Implemented by the Drizzle repository bound to the caller's transaction.
 */
export interface PaymentCreationRepository {
  create(payment: Payment): Promise<void>;
  save(
    payment: Payment,
    expected: { readonly version: number; readonly status: PaymentStatus },
  ): Promise<boolean>;
}

export interface PendingIdempotencyResponseInput {
  readonly userId: string;
  readonly key: string;
  readonly requestHash: string;
  readonly response: StoredResponse;
  readonly now: Date;
}

/**
 * Binds a provisional processing response to the idempotency key in the same
 * transaction that creates the payment. A duplicate can then never create a
 * second payment while the external outcome is still uncertain.
 */
export interface PaymentCreationIdempotencyRepository {
  savePendingResponse(input: PendingIdempotencyResponseInput): Promise<void>;
}

/**
 * Context handed to the creation unit of work. `transaction` stays opaque so
 * the application layer never imports Drizzle; pass it to
 * `WalletHoldPort.holdFunds(..., { transaction })`.
 */
export interface PaymentCreationTransactionContext {
  readonly transaction: unknown;
  readonly payments: PaymentCreationRepository;
  readonly idempotency: PaymentCreationIdempotencyRepository;
  readonly audit?: AuditPort;
}

export interface PaymentCreationTransactionPort {
  run<T>(
    work: (tx: PaymentCreationTransactionContext) => Promise<T>,
  ): Promise<T>;
}
