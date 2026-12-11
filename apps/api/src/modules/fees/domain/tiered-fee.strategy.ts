import { Money } from '@repo/shared-kernel';

import { DomainValidationError } from '../../../common/errors/domain.error.js';
import type { FeeStrategy } from './fee-strategy.js';
import { assertCurrency } from './fixed-fee.strategy.js';

export interface FeeTier {
  readonly upTo: Money | null;
  readonly fee: Money;
}

export class TieredFeeStrategy implements FeeStrategy {
  constructor(readonly tiers: readonly FeeTier[]) {
    if (tiers.length === 0) {
      throw new DomainValidationError(
        'Tiered fee requires at least one tier.',
        'FEE_TIERS_EMPTY',
      );
    }

    let previous: Money | null = null;
    for (let index = 0; index < tiers.length; index += 1) {
      const tier = tiers[index];
      if (tier.fee.isNegative()) {
        throw new DomainValidationError(
          'Tier fee must not be negative.',
          'FEE_TIER_NEGATIVE',
        );
      }
      if (tier.upTo === null) {
        if (index !== tiers.length - 1) {
          throw new DomainValidationError(
            'The open-ended tier must be last.',
            'FEE_TIER_ORDER',
          );
        }
      } else {
        assertCurrency(tier.upTo, tier.fee);
        if (tier.upTo.isNegative()) {
          throw new DomainValidationError(
            'Tier upper bound must not be negative.',
            'FEE_TIER_BOUND_NEGATIVE',
          );
        }
        if (previous !== null && tier.upTo.compare(previous) <= 0) {
          throw new DomainValidationError(
            'Tier upper bounds must be strictly ascending.',
            'FEE_TIER_ORDER',
          );
        }
        previous = tier.upTo;
      }
    }
  }

  calculate(amount: Money): Money {
    for (const tier of this.tiers) {
      if (tier.upTo === null || !amount.isGreaterThan(tier.upTo)) {
        assertCurrency(amount, tier.fee);
        return tier.fee.round(2);
      }
    }
    throw new DomainValidationError(
      'No fee tier matched the transaction amount.',
      'FEE_TIER_NOT_FOUND',
    );
  }
}
