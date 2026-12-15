import {
  assertAccountId,
  assertWalletId,
  LedgerTransaction,
  type CreateLedgerTransactionInput,
} from '../domain/index.js';
import type { WalletLedgerPort } from './wallet-ledger.port.js';
import type { WalletProvisioningAuditContext } from './wallet-provisioning.port.js';
import { LedgerAmount } from '../domain/ledger-amount.js';
import { DomainValidationError } from '../../../../common/errors/domain.error.js';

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

  getWallet(accountId: string) {
    assertAccountId(accountId);
    return this.ledger.getWalletByAccount(accountId);
  }

  getWalletBalances(accountId: string) {
    assertAccountId(accountId);
    return this.ledger.getWalletBalancesByAccount(accountId);
  }

  topUpWithAgentCash(input: {
    accountId: string;
    amount: string;
    actorId: string;
    idempotencyKey: string;
    reason?: string;
  }) {
    return this.ledger.topUpWithAgentCash(this.normalizeTopUpInput(input));
  }

  topUpWithCard(input: {
    accountId: string;
    amount: string;
    actorId: string;
    idempotencyKey: string;
    cardToken?: string;
    reason?: string;
  }) {
    const cardToken = input.cardToken?.trim();
    return this.ledger.topUpWithCard({
      ...this.normalizeTopUpInput(input),
      ...(cardToken ? { cardToken } : {}),
    });
  }

  private normalizeTopUpInput<
    T extends {
      accountId: string;
      amount: string;
      actorId: string;
      idempotencyKey: string;
      reason?: string;
    },
  >(input: T) {
    assertAccountId(input.accountId);
    if (!input.actorId.trim()) {
      throw new DomainValidationError(
        'An authenticated actor is required.',
        'TOPUP_ACTOR_REQUIRED',
      );
    }
    if (!input.idempotencyKey.trim()) {
      throw new DomainValidationError(
        'An Idempotency-Key header is required.',
        'TOPUP_IDEMPOTENCY_KEY_REQUIRED',
      );
    }

    const amount = LedgerAmount.parse(input.amount);
    if (amount.toFixed().startsWith('-')) {
      throw new DomainValidationError(
        'Top-up amount must be positive.',
        'TOPUP_AMOUNT_MUST_BE_POSITIVE',
      );
    }

    return {
      accountId: input.accountId.trim(),
      amount: amount.toFixed(),
      actorId: input.actorId.trim(),
      idempotencyKey: input.idempotencyKey.trim(),
      ...(input.reason !== undefined ? { reason: input.reason } : {}),
    };
  }

  listHistory(accountId: string, page: number, limit: number) {
    assertAccountId(accountId);
    return this.ledger.listWalletHistory(accountId, page, limit);
  }
}
