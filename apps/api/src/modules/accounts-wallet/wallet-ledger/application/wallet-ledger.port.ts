import type {
  CreateLedgerTransactionInput,
  WalletOwner,
} from '../domain/index.js';

export type {
  CreateLedgerTransactionInput,
  LedgerEntryInput,
  WalletOwner,
} from '../domain/index.js';

export const WALLET_LEDGER_PORT = Symbol('WALLET_LEDGER_PORT');

export interface WalletView {
  readonly id: string;
  readonly userId: string;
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
  createWalletForUser(owner: WalletOwner): Promise<WalletView>;
  createLedgerTransaction(
    input: CreateLedgerTransactionInput,
  ): Promise<LedgerTransactionView>;
  getWalletBalance(walletId: string): Promise<string>;
}
