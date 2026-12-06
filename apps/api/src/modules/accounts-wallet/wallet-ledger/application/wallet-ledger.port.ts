import type { Role } from '../../../../common/auth/roles.enum.js';

export const WALLET_LEDGER_PORT = Symbol('WALLET_LEDGER_PORT');

export interface WalletOwner {
  readonly id: string;
  readonly role: Role;
  readonly email?: string;
  readonly name?: string;
}

export interface WalletView {
  readonly id: string;
  readonly userId: string;
  readonly createdAt: Date;
}

export interface LedgerEntryInput {
  readonly walletId: string;
  /** Positive amounts are credits; negative amounts are debits. */
  readonly amount: string;
}

export interface CreateLedgerTransactionInput {
  readonly reference: string;
  readonly description?: string;
  readonly entries: readonly LedgerEntryInput[];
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
  createWalletForUser(owner: WalletOwner): Promise<WalletView>;
  createLedgerTransaction(
    input: CreateLedgerTransactionInput,
  ): Promise<LedgerTransactionView>;
  getWalletBalance(walletId: string): Promise<string>;
}
