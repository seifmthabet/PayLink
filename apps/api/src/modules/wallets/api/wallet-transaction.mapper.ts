import type { WalletHistoryItemView } from '../wallet-ledger/application/wallet-ledger.port.js';

export type WalletTransactionStatus = 'pending' | 'completed' | 'failed';
export type WalletTransactionDirection = 'debit' | 'credit';
export type WalletTransactionType =
  | 'top_up'
  | 'payment'
  | 'refund'
  | 'commission'
  | 'adjustment';

/** Public `WalletTransaction` response contract. */
export interface WalletTransactionResponse {
  readonly id: string;
  readonly type: WalletTransactionType;
  readonly amount: string;
  readonly direction: WalletTransactionDirection;
  readonly status: WalletTransactionStatus;
  readonly reference: string;
  readonly paymentReference: string | null;
  readonly currency: string;
  readonly description: string;
  readonly createdAt: Date;
}

/**
 * Maps a payment lifecycle status to the public wallet-transaction status.
 * Entries not tied to a payment are already posted, so they are completed.
 * A refund/release entry is completed once the payment reaches REFUNDED; the
 * original debit entries for that payment are reported as failed.
 */
export function mapWalletTransactionStatus(
  paymentStatus: string | null,
  entryType: string,
): WalletTransactionStatus {
  if (!paymentStatus) return 'completed';

  switch (paymentStatus) {
    case 'COMPLETED':
      return 'completed';
    case 'FAILED':
    case 'REJECTED':
      return 'failed';
    case 'REFUNDED':
      return entryType === 'REFUND' || entryType === 'HOLD_RELEASE'
        ? 'completed'
        : 'failed';
    default:
      // INITIATED, FUNDS_HELD, SENT_TO_BILLER and UNKNOWN are still in flight.
      return 'pending';
  }
}

/** Selects the explicit public fields; no internal ids or persistence state. */
export function toWalletTransactionResponse(
  item: WalletHistoryItemView,
): WalletTransactionResponse {
  return {
    id: item.id,
    type: item.type,
    amount: item.amount,
    direction: item.direction,
    status: mapWalletTransactionStatus(item.paymentStatus, item.entryType),
    reference: item.reference,
    paymentReference: item.paymentReference,
    currency: item.currency,
    description: item.description,
    createdAt: item.createdAt,
  };
}
