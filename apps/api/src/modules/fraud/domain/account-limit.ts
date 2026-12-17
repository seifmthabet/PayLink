import { Money } from '@repo/shared-kernel';

import { DomainValidationError } from '../../../common/errors/domain.error.js';

export type AccountLimitType = 'basic' | 'verified';

export interface AccountLimitUsage {
  readonly usedAmount: Money;
  readonly requestedAmount: Money;
  readonly remainingAmount: Money;
  readonly maximumAmount: Money;
}

export interface AccountLimitDecision {
  readonly allowed: boolean;
  readonly duplicate: boolean;
  readonly usage: AccountLimitUsage;
  readonly reason?: string;
}

export interface SinglePaymentLimitDecision {
  readonly allowed: boolean;
  readonly requestedAmount: Money;
  readonly maximumAmount: Money;
  readonly reason?: 'SINGLE_PAYMENT_LIMIT_EXCEEDED';
}

export function evaluateSinglePaymentLimit(input: {
  readonly requestedAmount: Money;
  readonly singlePaymentLimit: Money;
}): SinglePaymentLimitDecision {
  if (
    input.requestedAmount.isNegative() ||
    input.requestedAmount.isZero()
  ) {
    throw new DomainValidationError(
      'The requested payment amount must be positive.',
      'ACCOUNT_LIMIT_REQUEST_INVALID',
    );
  }

  if (input.requestedAmount.currency !== input.singlePaymentLimit.currency) {
    throw new DomainValidationError(
      'The account limit and payment currency must match.',
      'ACCOUNT_LIMIT_CURRENCY_MISMATCH',
    );
  }

  const allowed =
    input.requestedAmount.compare(input.singlePaymentLimit) <= 0;

  return {
    allowed,
    requestedAmount: input.requestedAmount,
    maximumAmount: input.singlePaymentLimit,
    ...(allowed ? {} : { reason: 'SINGLE_PAYMENT_LIMIT_EXCEEDED' }),
  };
}

export function parsePositiveLimit(
  value: string,
  currency: 'EGP' = 'EGP',
): Money {
  let amount: Money;
  try {
    amount = new Money(value, currency);
  } catch {
    throw new DomainValidationError(
      'The configured account limit is invalid.',
      'ACCOUNT_LIMIT_SETTING_INVALID',
      { setting: 'accountLimit' },
    );
  }
  if (amount.isNegative() || amount.isZero()) {
    throw new DomainValidationError(
      'The configured account limit must be positive.',
      'ACCOUNT_LIMIT_SETTING_INVALID',
      { setting: 'accountLimit' },
    );
  }
  return amount;
}

export function evaluateAccountLimit(input: {
  readonly usedAmount: Money;
  readonly requestedAmount: Money;
  readonly maximumAmount: Money;
  readonly duplicate?: boolean;
}): AccountLimitDecision {
  if (
    input.requestedAmount.isNegative() ||
    input.requestedAmount.isZero()
  ) {
    throw new DomainValidationError(
      'The requested payment amount must be positive.',
      'ACCOUNT_LIMIT_REQUEST_INVALID',
    );
  }

  if (
    input.requestedAmount.currency !== input.maximumAmount.currency ||
    input.usedAmount.currency !== input.maximumAmount.currency
  ) {
    throw new DomainValidationError(
      'The account limit and payment currency must match.',
      'ACCOUNT_LIMIT_CURRENCY_MISMATCH',
    );
  }

  const remainingAmount =
    input.usedAmount.isGreaterThan(input.maximumAmount)
      ? new Money('0.00', input.maximumAmount.currency)
      : input.maximumAmount.subtract(input.usedAmount);
  const allowed =
    input.usedAmount.add(input.requestedAmount).compare(input.maximumAmount) <= 0;

  return {
    allowed,
    duplicate: input.duplicate ?? false,
    usage: {
      usedAmount: input.usedAmount,
      requestedAmount: input.requestedAmount,
      remainingAmount,
      maximumAmount: input.maximumAmount,
    },
    ...(allowed ? {} : { reason: 'ACCOUNT_LIMIT_EXCEEDED' }),
  };
}
