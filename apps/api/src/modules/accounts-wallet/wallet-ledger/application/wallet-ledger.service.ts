import {
  LedgerTransaction,
  assertWalletId,
  type CreateLedgerTransactionInput,
} from '../domain/index.js';
import type { WalletLedgerPort } from './wallet-ledger.port.js';

/**
 * Use cases for the wallet ledger. All invariants live in `domain/`; this
 * service only validates ownership and hands normalized input to the port.
 */
export class WalletLedgerService {
  constructor(private readonly ledger: WalletLedgerPort) {}

  createLedgerTransaction(input: CreateLedgerTransactionInput) {
    const transaction = LedgerTransaction.create(input);

    return this.ledger.createLedgerTransaction(transaction.toInput());
  }

  getWalletBalance(walletId: string): Promise<string> {
    assertWalletId(walletId);

    return this.ledger.getWalletBalance(walletId);
  }
}
