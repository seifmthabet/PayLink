import {
  assertAccountId,
  assertWalletId,
  LedgerTransaction,
  type CreateLedgerTransactionInput,
} from '../domain/index.js';
import type { WalletLedgerPort } from './wallet-ledger.port.js';
import type { WalletProvisioningAuditContext } from './wallet-provisioning.port.js';

/**
 * Use cases for the wallet ledger. All invariants live in `domain/`; this
 * service only validates the account/wallet id and hands normalized input to
 * the port.
 */
export class WalletLedgerService {
  constructor(private readonly ledger: WalletLedgerPort) {}

  createWalletForAccount(
    accountId: string,
    auditContext?: WalletProvisioningAuditContext,
  ) {
    assertAccountId(accountId);

    return this.ledger.createWalletForAccount(accountId, auditContext);
  }

  createLedgerTransaction(input: CreateLedgerTransactionInput) {
    const transaction = LedgerTransaction.create(input);

    return this.ledger.createLedgerTransaction(transaction.toInput());
  }

  getWalletBalance(walletId: string): Promise<string> {
    assertWalletId(walletId);

    return this.ledger.getWalletBalance(walletId);
  }
}
