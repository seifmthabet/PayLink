import {
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import type { AccountStatus } from '../domain/index.js';
import type { AccountTransactionPort } from './account-transaction.port.js';
import { toAccountView, type AccountView } from './account.view.js';

export interface UpdateAccountStatusInput {
  readonly accountId: string;
  readonly status: AccountStatus;
  readonly actorId: string;
  readonly reason?: string;
}

export class UpdateAccountStatusService {
  constructor(private readonly transactions: AccountTransactionPort) {}

  update(input: UpdateAccountStatusInput): Promise<AccountView> {
    if (input.status === 'blocked' && !input.reason?.trim()) {
      throw new DomainValidationError(
        'A blocking reason is required.',
        'ACCOUNT_BLOCK_REASON_REQUIRED',
      );
    }

    return this.transactions.run(async ({ accounts, audit }) => {
      const account = await accounts.findByIdForUpdate(input.accountId);
      if (!account) {
        throw new EntityNotFoundError(
          'Account not found.',
          'ACCOUNT_NOT_FOUND',
          { accountId: input.accountId },
        );
      }

      if (account.status === input.status) {
        return toAccountView(account);
      }

      const updated = await accounts.updateStatus(account.id, input.status);
      await audit.record({
        action:
          input.status === 'blocked'
            ? 'ACCOUNT_BLOCKED'
            : 'ACCOUNT_UNBLOCKED',
        entityType: 'account',
        entityId: account.id,
        actorId: input.actorId,
        actorType: 'USER',
        reason: input.reason?.trim() || null,
        details: {
          before: account.status,
          after: updated.status,
        },
      });

      return toAccountView(updated);
    });
  }
}
