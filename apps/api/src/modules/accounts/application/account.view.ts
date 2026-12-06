import type { Role } from '../../../common/auth/roles.enum.js';
import type {
  Account,
  AccountStatus,
  VerificationLevel,
} from '../domain/index.js';

/**
 * Public account projection. It deliberately has no `passwordHash` or
 * `identifier` field, so an HTTP response cannot leak either by accident.
 */
export interface AccountView {
  readonly id: string;
  readonly role: Role;
  readonly name: string | null;
  readonly email: string | null;
  readonly phone: string | null;
  readonly status: AccountStatus;
  readonly verificationLevel: VerificationLevel;
  readonly createdAt: Date;
}

export function toAccountView(account: Account): AccountView {
  return {
    id: account.id,
    role: account.role,
    name: account.name,
    email: account.email,
    phone: account.phone,
    status: account.status,
    verificationLevel: account.verificationLevel,
    createdAt: account.createdAt,
  };
}
