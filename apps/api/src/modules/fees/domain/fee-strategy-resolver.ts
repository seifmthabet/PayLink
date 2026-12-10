import { Money } from '@repo/shared-kernel';

import { DomainValidationError } from '../../../common/errors/domain.error.js';
import { FixedFeeStrategy } from './fixed-fee.strategy.js';
import { PercentageFeeStrategy } from './percentage-fee.strategy.js';
import type { FeeStrategy } from './fee-strategy.js';
import { TieredFeeStrategy } from './tiered-fee.strategy.js';

export type FeeStrategyType = 'FIXED' | 'PERCENTAGE' | 'TIERED';

export interface FixedFeeConfig {
  readonly fee: string;
}

export interface PercentageFeeConfig {
  readonly percentage: string;
  readonly minimumFee: string;
}

export interface FeeTierConfig {
  readonly upTo: string | null;
  readonly fee: string;
}

export interface TieredFeeConfig {
  readonly tiers: readonly FeeTierConfig[];
}

export type FeePolicyConfiguration =
  | { readonly type: 'FIXED'; readonly config: FixedFeeConfig }
  | { readonly type: 'PERCENTAGE'; readonly config: PercentageFeeConfig }
  | { readonly type: 'TIERED'; readonly config: TieredFeeConfig };

export class FeeStrategyResolver {
  resolve(policy: FeePolicyConfiguration, currency = 'EGP'): FeeStrategy {
    switch (policy.type) {
      case 'FIXED':
        validateKeys(policy.config, ['fee']);
        return new FixedFeeStrategy(new Money(policy.config.fee, currency));
      case 'PERCENTAGE':
        validateKeys(policy.config, ['percentage', 'minimumFee']);
        return new PercentageFeeStrategy(
          policy.config.percentage,
          new Money(policy.config.minimumFee, currency),
        );
      case 'TIERED':
        validateKeys(policy.config, ['tiers']);
        if (!Array.isArray(policy.config.tiers)) {
          throw new DomainValidationError(
            'Tiered fee config must contain a tiers array.',
            'FEE_CONFIG_INVALID',
          );
        }
        return new TieredFeeStrategy(
          policy.config.tiers.map((tier) => {
            validateKeys(tier, ['upTo', 'fee']);
            return {
              upTo:
                tier.upTo === null
                  ? null
                  : new Money(tier.upTo, currency),
              fee: new Money(tier.fee, currency),
            };
          }),
        );
      default:
        throw new DomainValidationError(
          'Unsupported fee strategy type.',
          'FEE_STRATEGY_UNSUPPORTED',
        );
    }
  }
}

function validateKeys(
  config: object,
  expected: readonly string[],
): void {
  const actual = Object.keys(config);
  const unexpected = actual.filter((key) => !expected.includes(key));
  if (unexpected.length > 0) {
    throw new DomainValidationError(
      'Fee strategy configuration contains unsupported keys.',
      'FEE_CONFIG_INVALID',
      { unexpected },
    );
  }
}
