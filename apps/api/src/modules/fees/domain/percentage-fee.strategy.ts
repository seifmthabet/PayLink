import { Money } from '@repo/shared-kernel';

import { DomainValidationError } from '../../../common/errors/domain.error.js';
import type { FeeStrategy } from './fee-strategy.js';
import { assertCurrency } from './fixed-fee.strategy.js';

export class PercentageFeeStrategy implements FeeStrategy {
  readonly percentage: string;

  constructor(
    percentage: string,
    readonly minimumFee: Money,
  ) {
    if (!/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(percentage.trim())) {
      throw new DomainValidationError(
        'Percentage must be a decimal string between zero and one.',
        'FEE_INVALID_PERCENTAGE',
      );
    }
    if (minimumFee.isNegative()) {
      throw new DomainValidationError(
        'Minimum fee must not be negative.',
        'FEE_MINIMUM_NEGATIVE',
      );
    }
    this.percentage = percentage.trim();
  }

  calculate(amount: Money): Money {
    assertCurrency(amount, this.minimumFee);
    const calculated = amount.multiply(this.percentage).round(2);
    return calculated.isGreaterThan(this.minimumFee)
      ? calculated
      : this.minimumFee.round(2);
  }
}
