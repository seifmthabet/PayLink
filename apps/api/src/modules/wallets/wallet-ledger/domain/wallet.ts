import { DomainValidationError } from '../../../../common/errors/domain.error.js';

/**
 * Wallet kinds. System wallets (biller clearing, platform fee) are added in
 * #35; #33 only creates CUSTOMER and AGENT wallets.
 */
export const WALLET_TYPES = [
  'CUSTOMER',
  'AGENT',
  'PLATFORM_FEE',
  'BILLER_CLEARING',
] as const;

export type WalletType = (typeof WALLET_TYPES)[number];

/**
 * Wallet invariants. The wallet module does not know what an account is: it
 * only requires a non-empty account id, because the account row is created and
 * validated by the accounts module before provisioning runs.
 */
export function assertAccountId(accountId: string): void {
  if (accountId.trim().length === 0) {
    throw new DomainValidationError(
      'A wallet owner must have a non-empty account id.',
      'WALLET_ACCOUNT_ID_REQUIRED',
    );
  }
}

export function assertWalletId(walletId: string): void {
  if (walletId.trim().length === 0) {
    throw new DomainValidationError(
      'A wallet id is required to calculate its balance.',
      'WALLET_ID_REQUIRED',
    );
  }
}
