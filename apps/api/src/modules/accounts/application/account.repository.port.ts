import type {
  Account,
  AccountStatus,
  VerificationLevel,
} from '../domain/index.js';

export const ACCOUNT_REPOSITORY_PORT = Symbol('ACCOUNT_REPOSITORY_PORT');

/**
 * Persistence port for `accounts.account`. The registration and verification
 * use cases receive an instance bound to their database transaction through
 * `AccountTransactionPort`.
 */
export interface AccountRepositoryPort {
  insert(account: Account): Promise<void>;
  findById(id: string): Promise<Account | null>;
  findByIdentifier(identifier: string): Promise<Account | null>;
  /** Row lock used by the admin verification flow before reading/writing. */
  findByIdForUpdate(id: string): Promise<Account | null>;
  updateVerificationLevel(
    id: string,
    level: VerificationLevel,
  ): Promise<Account>;
  updateStatus(id: string, status: AccountStatus): Promise<Account>;
}
