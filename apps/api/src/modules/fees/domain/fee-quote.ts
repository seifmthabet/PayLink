import type { Money } from '@repo/shared-kernel';

export interface FeeQuote {
  readonly billerId: string;
  readonly amount: Money;
  readonly baseFee: Money;
  readonly effectiveFee: Money;
  readonly commission: Money;
  readonly promotionId: string | null;
}
