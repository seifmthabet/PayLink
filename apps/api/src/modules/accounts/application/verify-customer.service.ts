import { Role } from '../../../common/auth/roles.enum.js';
import {
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import type { VerificationLevel } from '../domain/index.js';
import type { AccountTransactionPort } from './account-transaction.port.js';
import { toAccountView, type AccountView } from './account.view.js';

export interface VerifyCustomerInput {
  readonly accountId: string;
  readonly level: VerificationLevel;
  readonly actorId: string;
  readonly reason?: string | null;
}

/**
 * Admin verification change (FR-2). The row lock makes the before/after
 * snapshot and the audit row agree under concurrent admin requests.
 */
export class VerifyCustomerService {
  constructor(private readonly transactions: AccountTransactionPort) {}

  verify(input: VerifyCustomerInput): Promise<AccountView> {
    return this.transactions.run(async ({ accounts, audit }) => {
      const account = await accounts.findByIdForUpdate(input.accountId);

      if (!account) {
        throw new EntityNotFoundError(
          'Account not found.',
          'ACCOUNT_NOT_FOUND',
          { accountId: input.accountId },
        );
      }

      if (account.role !== Role.Customer) {
        throw new DomainValidationError(
          'Only customer accounts have a verification level.',
          'ONLY_CUSTOMERS_HAVE_VERIFICATION',
        );
      }

      if (account.verificationLevel === input.level) {
        return toAccountView(account);
      }

      const updated = await accounts.updateVerificationLevel(
        account.id,
        input.level,
      );

      await audit.record({
        action: 'account.verification.changed',
        entityType: 'account',
        entityId: account.id,
        actorId: input.actorId,
        actorType: 'ADMIN',
        reason: input.reason ?? null,
        details: {
          before: account.verificationLevel,
          after: updated.verificationLevel,
        },
      });

      return toAccountView(updated);
    });
  }
}
