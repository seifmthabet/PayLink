import type { AuditPort } from '../../audit/index.js';
import type { WalletProvisioningPort } from '../../wallets/index.js';
import type { AccountRepositoryPort } from './account.repository.port.js';

export const ACCOUNT_TRANSACTION_PORT = Symbol('ACCOUNT_TRANSACTION_PORT');

/**
 * Everything a write use case needs, already bound to one database
 * transaction. The accounts module owns the transaction; the wallet and audit
 * rows commit or roll back with the account row.
 */
export interface AccountTransactionContext {
  readonly accounts: AccountRepositoryPort;
  readonly walletProvisioning: WalletProvisioningPort;
  readonly audit: AuditPort;
}

export interface AccountTransactionPort {
  run<T>(work: (context: AccountTransactionContext) => Promise<T>): Promise<T>;
}
