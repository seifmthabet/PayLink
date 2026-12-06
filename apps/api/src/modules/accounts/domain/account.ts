import { DomainValidationError } from '../../../common/errors/domain.error.js';
import { Role } from '../../../common/auth/roles.enum.js';
import type { AccountStatus } from './account-status.js';
import type { VerificationLevel } from './verification-level.js';

/**
 * A PayLink account. `passwordHash` never leaves the application layer: the
 * HTTP response is built from `AccountView` in `application/account.view.ts`.
 */
export interface Account {
  readonly id: string;
  readonly role: Role;
  readonly name: string | null;
  readonly email: string | null;
  readonly phone: string | null;
  readonly identifier: string | null;
  readonly passwordHash: string | null;
  readonly status: AccountStatus;
  readonly verificationLevel: VerificationLevel;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateCustomerAccountInput {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly phone: string;
  readonly identifier: string;
  readonly passwordHash: string;
}

function requireText(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new DomainValidationError(
      `A customer ${field} is required.`,
      'ACCOUNT_FIELD_REQUIRED',
      { field },
    );
  }
  return trimmed;
}

/**
 * Builds a new customer account: role `customer`, status `active` and the
 * Basic verification level required by FR-1.
 */
export function createCustomerAccount(
  input: CreateCustomerAccountInput,
): Account {
  const now = new Date();

  return {
    id: requireText(input.id, 'id'),
    role: Role.Customer,
    name: requireText(input.name, 'name'),
    email: requireText(input.email, 'email'),
    phone: requireText(input.phone, 'phone'),
    identifier: requireText(input.identifier, 'identifier'),
    passwordHash: requireText(input.passwordHash, 'password hash'),
    status: 'active',
    verificationLevel: 'basic',
    createdAt: now,
    updatedAt: now,
  };
}
