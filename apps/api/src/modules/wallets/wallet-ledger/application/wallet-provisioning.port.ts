import type { WalletActorType } from '../domain/index.js';
import type { WalletView } from './wallet-ledger.port.js';

export const WALLET_PROVISIONING_PORT = Symbol('WALLET_PROVISIONING_PORT');

/**
 * The transaction handle stays opaque, following the outbox port pattern, so
 * the accounts application layer never imports Drizzle.
 */
export type WalletProvisioningTransaction = unknown;

export interface WalletProvisioningAuditContext {
  readonly actorId?: string | null;
  readonly actorType?: WalletActorType;
  readonly reason?: string | null;
  readonly correlationId?: string | null;
}

/**
 * The wallet side of registration: create the owner's wallet inside a
 * transaction the caller owns. The wallets module never creates the account
 * row and never imports the accounts module.
 */
export interface WalletProvisioningPort {
  createWalletForAccount(
    accountId: string,
    transaction?: WalletProvisioningTransaction,
    auditContext?: WalletProvisioningAuditContext,
  ): Promise<WalletView>;
}
