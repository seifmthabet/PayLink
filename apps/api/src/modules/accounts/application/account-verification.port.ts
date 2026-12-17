import type { VerificationLevel } from '../domain/verification-level.js';
import type { AccountStatus } from '../domain/account-status.js';

export const ACCOUNT_VERIFICATION_PORT = Symbol('ACCOUNT_VERIFICATION_PORT');

export interface AccountVerificationView {
  readonly accountId: string;
  readonly verificationLevel: VerificationLevel;
  readonly status: AccountStatus;
}

export interface AccountVerificationTransaction {
  readonly transaction: unknown;
}

export interface AccountVerificationPort {
  getVerificationLevel(
    accountId: string,
    transaction?: AccountVerificationTransaction,
  ): Promise<AccountVerificationView | null>;
}
