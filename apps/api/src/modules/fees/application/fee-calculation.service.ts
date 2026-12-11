import { Money } from '@repo/shared-kernel';
import type { Clock } from '@repo/shared-kernel';

import { EntityNotFoundError } from '../../../common/errors/domain.error.js';
import type { FeeQuote } from '../domain/fee-quote.js';
import { FeeStrategyResolver, type FeePolicyConfiguration } from '../domain/fee-strategy-resolver.js';
import { Promotion } from '../domain/promotion.js';
import {
  type FeePolicyCategory,
  type FeePolicyPort,
  type FeePromotionPort,
} from './fees.port.js';

export interface CalculateFeeInput {
  readonly billerId: string;
  readonly category: FeePolicyCategory;
  readonly amount: Money;
}

export class FeeCalculationService {
  constructor(
    private readonly policies: FeePolicyPort,
    private readonly promotions: FeePromotionPort,
    private readonly resolver: FeeStrategyResolver,
    private readonly clock: Clock,
  ) {}

  async calculate(input: CalculateFeeInput): Promise<FeeQuote> {
    const policy = await this.policies.findApplicable(
      input.billerId,
      input.category,
    );
    if (!policy) {
      throw new EntityNotFoundError(
        'No active fee policy exists for this biller or category.',
        'FEE_POLICY_NOT_FOUND',
      );
    }

    const policyConfiguration: FeePolicyConfiguration = {
      type: policy.type,
      config: policy.config,
    } as FeePolicyConfiguration;
    const strategy = this.resolver.resolve(policyConfiguration, input.amount.currency);
    const baseFee = strategy.calculate(input.amount).round(2);

    const now = this.clock.now();
    const promotionSnapshot =
      await this.promotions.findActivePromotion(input.billerId, now);
    const promotion = promotionSnapshot
      ? Promotion.create(promotionSnapshot)
      : null;
    const effectiveFee = promotion
      ? promotion.effectiveFee(input.billerId, now, baseFee)
      : baseFee;
    const commission = effectiveFee.multiply('0.40').round(2);

    return {
      billerId: input.billerId,
      amount: input.amount,
      baseFee,
      effectiveFee,
      commission,
      promotionId: promotion?.snapshot.id ?? null,
    };
  }
}
