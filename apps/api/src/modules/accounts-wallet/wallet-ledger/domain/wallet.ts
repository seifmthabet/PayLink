import type { Role } from '../../../../common/auth/roles.enum.js';
import { DomainValidationError } from '../../../../common/errors/domain.error.js';

/**
 * The owner of a wallet. Mirrors the persisted `wallet.users` row closely
 * enough for the application layer to create a wallet without depending on
 * the database adapter.
 */
export interface WalletOwner {
  readonly id: string;
  readonly role: Role;
  readonly email?: string;
  readonly name?: string;
}

export function assertWalletOwnerId(owner: Pick<WalletOwner, 'id'>): void {
  if (owner.id.trim().length === 0) {
    throw new DomainValidationError(
      'A wallet owner must have a non-empty user id.',
      'WALLET_OWNER_ID_REQUIRED',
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
