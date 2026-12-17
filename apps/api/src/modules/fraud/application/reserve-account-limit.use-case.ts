import { Money } from '@repo/shared-kernel';

import {
  ConflictDomainError,
  DomainValidationError,
  EntityNotFoundError,
  ForbiddenDomainError,
} from '../../../common/errors/domain.error.js';
import type { AccountVerificationPort } from '../../accounts/index.js';
import type {
  FraudSettingsProvider,
  LimitsProvider,
} from '../../settings/index.js';
import type { Clock } from '@repo/shared-kernel';
import {
  evaluateSinglePaymentLimit,
  parsePositiveLimit,
  type AccountLimitDecision,
  type AccountLimitType,
} from '../domain/account-limit.js';
import type {
  FraudAccountLimitPort,
  ReserveAccountLimitInput,
} from './account-limit.port.js';

export interface AccountLimitRepositoryPort {
  reserve(input: {
    readonly accountId: string;
    readonly paymentId: string;
    readonly requestedAmount: Money;
    readonly maximumAmount: Money;
    readonly accountType: AccountLimitType;
    readonly now: Date;
    readonly transaction?: unknown;
  }): Promise<AccountLimitDecision>;
}

export class ReserveAccountLimitUseCase implements FraudAccountLimitPort {
  constructor(
    private readonly accounts: AccountVerificationPort,
    private readonly settings: FraudSettingsProvider,
    private readonly limits: LimitsProvider,
    private readonly repository: AccountLimitRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async reserve(
    input: ReserveAccountLimitInput,
  ): Promise<AccountLimitDecision> {
    const account = await this.accounts.getVerificationLevel(
      input.accountId,
      input.transaction ? { transaction: input.transaction } : undefined,
    );
    if (!account) {
      throw new EntityNotFoundError('Account not found.', 'ACCOUNT_NOT_FOUND', {
        accountId: input.accountId,
      });
    }

    if (account.status === 'blocked') {
      throw new ForbiddenDomainError(
        'This account is blocked from making payments.',
        'ACCOUNT_BLOCKED',
      );
    }

    const configured = await this.settings.getFraudSettings();
    const accountLimits = this.limits.getLimits(account.verificationLevel);
    const singlePaymentLimit = parsePositiveLimit(
      accountLimits.singlePaymentLimit,
      'EGP',
    );
    const minimumAmount = parsePositiveLimit(
      configured.minimumPaymentAmount,
      'EGP',
    );
    const maximumPaymentAmount = parsePositiveLimit(
      configured.maximumPaymentAmount,
      'EGP',
    );
    const configuredDailyLimit = parsePositiveLimit(
      account.verificationLevel === 'basic'
        ? configured.basicDailyLimit
        : configured.verifiedDailyLimit,
      'EGP',
    );
    const accountDailyLimit = parsePositiveLimit(
      accountLimits.dailyLimit,
      'EGP',
    );
    const maximumDailyAmount = accountDailyLimit.isLessThan(
      configuredDailyLimit,
    )
      ? accountDailyLimit
      : configuredDailyLimit;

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
          accountType: account.verificationLevel,
          singlePaymentLimit: singlePaymentLimit.toFixed(2),
          requestedAmount: requestedAmount.toFixed(2),
          currency: 'EGP',
        },
      );
    }
    if (requestedAmount.isLessThan(minimumAmount)) {
      throw new DomainValidationError(
        'The payment amount is below the minimum allowed amount.',
        'PAYMENT_AMOUNT_BELOW_MINIMUM',
        {
          minimumAmount: minimumAmount.toFixed(2),
          requestedAmount: requestedAmount.toFixed(2),
        },
      );
    }
    if (requestedAmount.isGreaterThan(maximumPaymentAmount)) {
      throw new DomainValidationError(
        'The payment amount exceeds the maximum allowed amount.',
        'PAYMENT_AMOUNT_ABOVE_MAXIMUM',
        {
          maximumAmount: maximumPaymentAmount.toFixed(2),
          requestedAmount: requestedAmount.toFixed(2),
        },
      );
    }

    const decision = await this.repository.reserve({
      accountId: input.accountId,
      paymentId: input.paymentId,
      requestedAmount,
      maximumAmount: maximumDailyAmount,
      accountType: account.verificationLevel,
      now: this.clock.now(),
      transaction: input.transaction,
    });

    if (!decision.allowed) {
      throw new ConflictDomainError(
        'The configured account limit would be exceeded.',
        'ACCOUNT_LIMIT_EXCEEDED',
        {
          accountType: account.verificationLevel,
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
}
