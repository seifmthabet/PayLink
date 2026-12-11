import type { Money } from '@repo/shared-kernel';

export interface FeeStrategy {
  calculate(amount: Money): Money;
}
