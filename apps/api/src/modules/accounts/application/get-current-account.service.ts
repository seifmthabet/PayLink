import { EntityNotFoundError } from '../../../common/errors/domain.error.js';
import type { Limits, LimitsProvider } from '../../settings/index.js';
import type { AccountRepositoryPort } from './account.repository.port.js';
import { toAccountView, type AccountView } from './account.view.js';

export interface CurrentAccountResult {
  readonly user: AccountView;
  readonly limits: Limits;
}

/**
 * `GET /v1/auth/me`: resolves the bearer token to a live account and returns
 * the limits for its current verification level.
 */
export class GetCurrentAccountService {
  constructor(
    private readonly accounts: AccountRepositoryPort,
    private readonly limits: LimitsProvider,
  ) {}

  async getCurrent(accountId: string): Promise<CurrentAccountResult> {
    const account = await this.accounts.findById(accountId);

    if (!account) {
      throw new EntityNotFoundError(
        'Account not found.',
        'ACCOUNT_NOT_FOUND',
        { accountId },
      );
    }

    return {
      user: toAccountView(account),
      limits: this.limits.getLimits(account.verificationLevel),
    };
  }
}
