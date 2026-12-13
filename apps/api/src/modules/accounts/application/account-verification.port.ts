import type { VerificationLevel } from '../domain/verification-level.js';

export const ACCOUNT_VERIFICATION_PORT = Symbol('ACCOUNT_VERIFICATION_PORT');

export interface AccountVerificationView {
  readonly accountId: string;
  readonly verificationLevel: VerificationLevel;
}

export interface AccountVerificationPort {
  getVerificationLevel(
    accountId: string,
  ): Promise<AccountVerificationView | null>;
}
