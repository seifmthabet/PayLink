import { Money } from '@repo/shared-kernel';

import {
  ConflictDomainError,
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import type { AccountVerificationPort } from '../../accounts/index.js';
import type { LimitsProvider, LimitsLevel } from '../../settings/index.js';
import type { Clock } from '@repo/shared-kernel';
import {
  evaluateSinglePaymentLimit,
  parsePositiveLimit,
  type AccountLimitDecision,
  type AccountLimitType,
} from '../domain/account-limit.js';
import type {
  AccountLimitTransactionOptions,
  FinalizeAccountLimitInput,
  FraudAccountLimitPort,
  ReleaseAccountLimitInput,
  ReserveAccountLimitInput,
} from './account-limit.port.js';

export interface AccountLimitRepositoryPort {
  reserve(
    input: {
      readonly accountId: string;
      readonly paymentId: string;
      readonly requestedAmount: Money;
      readonly maximumAmount: Money;
      readonly accountType: AccountLimitType;
      readonly now: Date;
    },
    options?: AccountLimitTransactionOptions,
  ): Promise<AccountLimitDecision>;
  finalize(
    input: FinalizeAccountLimitInput,
    options?: AccountLimitTransactionOptions,
  ): Promise<void>;
  release(
    input: ReleaseAccountLimitInput,
    options?: AccountLimitTransactionOptions,
  ): Promise<void>;
}

export class ReserveAccountLimitUseCase
  implements FraudAccountLimitPort
{
  constructor(
    private readonly accounts: AccountVerificationPort,
    private readonly limits: LimitsProvider,
    private readonly repository: AccountLimitRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async reserve(
    input: ReserveAccountLimitInput,
    options?: AccountLimitTransactionOptions,
  ): Promise<AccountLimitDecision> {
    const account = await this.accounts.getVerificationLevel(input.accountId);
    if (!account) {
      throw new EntityNotFoundError(
        'Account not found.',
        'ACCOUNT_NOT_FOUND',
        { accountId: input.accountId },
      );
    }

    const level: LimitsLevel = account.verificationLevel;
    const configured = this.limits.getLimits(level);
    const singlePaymentLimit = parsePositiveLimit(
      configured.singlePaymentLimit,
      'EGP',
    );
    const maximumAmount = parsePositiveLimit(configured.dailyLimit, 'EGP');

    let requestedAmount: Money;
    try {
      requestedAmount = new Money(input.amount, 'EGP');
    } catch {
      throw new DomainValidationError(
        'The requested payment amount is invalid.',
        'ACCOUNT_LIMIT_REQUEST_INVALID',
      );
    }
    if (requestedAmount.isNegative() || requestedAmount.isZero()) {
      throw new DomainValidationError(
        'The requested payment amount must be positive.',
        'ACCOUNT_LIMIT_REQUEST_INVALID',
      );
    }

    const singleDecision = evaluateSinglePaymentLimit({
      requestedAmount,
      singlePaymentLimit,
    });
    if (!singleDecision.allowed) {
      throw new DomainValidationError(
        'The requested payment amount exceeds the account single-payment limit.',
        'SINGLE_PAYMENT_LIMIT_EXCEEDED',
        {
          accountType: level,
          singlePaymentLimit: singlePaymentLimit.toFixed(2),
          requestedAmount: requestedAmount.toFixed(2),
          currency: 'EGP',
        },
      );
    }

    const decision = await this.repository.reserve(
      {
        accountId: input.accountId,
        paymentId: input.paymentId,
        requestedAmount,
        maximumAmount,
        accountType: level,
        now: this.clock.now(),
      },
      options,
    );

    if (!decision.allowed) {
      throw new ConflictDomainError(
        'The configured account limit would be exceeded.',
        'ACCOUNT_LIMIT_EXCEEDED',
        {
          accountType: level,
          maximumAmount: decision.usage.maximumAmount.toFixed(2),
          remainingAmount: decision.usage.remainingAmount.toFixed(2),
          requestedAmount: decision.usage.requestedAmount.toFixed(2),
          usedAmount: decision.usage.usedAmount.toFixed(2),
          currency: 'EGP',
        },
      );
    }

    return decision;
  }

  finalize(
    input: FinalizeAccountLimitInput,
    options?: AccountLimitTransactionOptions,
  ): Promise<void> {
    return this.repository.finalize(input, options);
  }

  release(
    input: ReleaseAccountLimitInput,
    options?: AccountLimitTransactionOptions,
  ): Promise<void> {
    return this.repository.release(input, options);
  }
}
