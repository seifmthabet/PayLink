import type { PaymentStatus } from '@repo/contracts';

import type { Payment } from '../domain/payment.js';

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

/**
 * Context handed to the creation unit of work. `transaction` stays opaque so
 * the application layer never imports Drizzle; pass it to
 * `WalletHoldPort.holdFunds(..., { transaction })`.
 */
export interface PaymentCreationTransactionContext {
  readonly transaction: unknown;
  readonly payments: PaymentCreationRepository;
}

export interface PaymentCreationTransactionPort {
  run<T>(
    work: (tx: PaymentCreationTransactionContext) => Promise<T>,
  ): Promise<T>;
}
