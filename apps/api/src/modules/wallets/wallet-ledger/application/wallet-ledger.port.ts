import type { CreateLedgerTransactionInput } from '../domain/index.js';
import type { WalletType } from '../domain/index.js';
import type { WalletProvisioningAuditContext } from './wallet-provisioning.port.js';

export type {
  CreateLedgerTransactionInput,
  LedgerEntryInput,
} from '../domain/index.js';

export const WALLET_LEDGER_PORT = Symbol('WALLET_LEDGER_PORT');

/**
 * Read-only view of the ledger entries that belong to one payment. Wallets
 * owns this port; payments consumes it through `wallets/index.js`.
 */
export const PAYMENT_LEDGER_READ_PORT = Symbol('PAYMENT_LEDGER_READ_PORT');

/**
 * How much of a payment's ledger history the caller may see:
 *
 * - `account`: entries on wallets owned by that account (customer view);
 * - `wallet`: entries on one specific wallet (agent view, the payment's agent
 *   wallet);
 * - `all`: every entry linked to the payment, including system wallets
 *   (support view).
 */
export type PaymentLedgerScope =
  | { readonly kind: 'account'; readonly accountId: string }
  | { readonly kind: 'wallet'; readonly walletId: string }
  | { readonly kind: 'all' };

export interface PaymentLedgerEntryView {
  readonly id: string;
  readonly reference: string;
  readonly walletId: string;
  readonly accountId: string | null;
  readonly systemKey: string | null;
  readonly walletType: WalletType;
  readonly entryType: string;
  readonly bucket: string;
  readonly amount: string;
  readonly direction: 'debit' | 'credit';
  readonly currency: string;
  readonly description: string | null;
  readonly createdAt: Date;
}

export interface PaymentLedgerReadPort {
  /** Entries linked to the payment, filtered by the caller's ledger scope. */
  listPaymentEntries(
    paymentId: string,
    scope: PaymentLedgerScope,
  ): Promise<readonly PaymentLedgerEntryView[]>;
}

export interface WalletView {
  readonly id: string;
  readonly accountId: string | null;
  readonly systemKey: string | null;
  readonly walletType: WalletType;
  readonly currency: string;
  readonly createdAt: Date;
}

export interface LedgerEntryView {
  readonly id: string;
  readonly walletId: string;
  readonly amount: string;
  readonly createdAt: Date;
}

export interface LedgerTransactionView {
  readonly id: string;
  readonly reference: string;
  readonly description: string | null;
  readonly createdAt: Date;
  readonly entries: readonly LedgerEntryView[];
}

export interface WalletLedgerPort {
  createWalletForAccount(
    accountId: string,
    auditContext?: WalletProvisioningAuditContext,
  ): Promise<WalletView>;
  createLedgerTransaction(
    input: CreateLedgerTransactionInput,
  ): Promise<LedgerTransactionView>;
  getWalletBalance(walletId: string): Promise<string>;
}
