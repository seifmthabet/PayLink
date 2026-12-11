import { Money } from '@repo/shared-kernel';

import { DomainValidationError } from '../../../common/errors/domain.error.js';
import type { FeeStrategy } from './fee-strategy.js';

export class FixedFeeStrategy implements FeeStrategy {
  constructor(readonly fee: Money) {
    if (fee.isNegative()) {
      throw new DomainValidationError(
        'Fixed fee must not be negative.',
        'FEE_FIXED_NEGATIVE',
      );
    }
  }

  calculate(amount: Money): Money {
    assertCurrency(amount, this.fee);
    return this.fee.round(2);
  }
}

export function assertCurrency(amount: Money, fee: Money): void {
  if (amount.currency !== fee.currency) {
    throw new DomainValidationError(
      'Fee and transaction currencies must match.',
      'FEE_CURRENCY_MISMATCH',
    );
  }
}
