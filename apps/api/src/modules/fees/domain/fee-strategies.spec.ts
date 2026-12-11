import { describe, expect, it } from 'vitest';
import { Money } from '@repo/shared-kernel';

import { FixedFeeStrategy } from './fixed-fee.strategy.js';
import { PercentageFeeStrategy } from './percentage-fee.strategy.js';
import { TieredFeeStrategy } from './tiered-fee.strategy.js';
import { FeeStrategyResolver } from './fee-strategy-resolver.js';
import { Promotion } from './promotion.js';

describe('fee strategies', () => {
  it('returns a fixed configured fee', () => {
    expect(
      new FixedFeeStrategy(new Money('2.50', 'EGP'))
        .calculate(new Money('100.00', 'EGP'))
        .toFixed(2),
    ).toBe('2.50');
  });

  it('calculates a percentage with a minimum', () => {
    const strategy = new PercentageFeeStrategy(
      '0.015',
      new Money('1.00', 'EGP'),
    );
    expect(strategy.calculate(new Money('50.00', 'EGP')).toFixed(2)).toBe('1.00');
    expect(strategy.calculate(new Money('200.00', 'EGP')).toFixed(2)).toBe('3.00');
  });

  it('selects internet fee tiers inclusively', () => {
    const strategy = new TieredFeeStrategy([
      { upTo: new Money('200.00', 'EGP'), fee: new Money('2.00', 'EGP') },
      { upTo: null, fee: new Money('4.00', 'EGP') },
    ]);
    expect(strategy.calculate(new Money('200.00', 'EGP')).toFixed(2)).toBe('2.00');
    expect(strategy.calculate(new Money('200.01', 'EGP')).toFixed(2)).toBe('4.00');
  });

  it('resolves supported strategies and rejects unsupported types', () => {
    const resolver = new FeeStrategyResolver();
    expect(
      resolver
        .resolve({ type: 'FIXED', config: { fee: '2.50' } })
        .calculate(new Money('10.00', 'EGP'))
        .toFixed(2),
    ).toBe('2.50');
    expect(() =>
      resolver.resolve(
        { type: 'UNKNOWN', config: {} } as never,
      ),
    ).toThrow();
  });

  it('applies promotion only inside the active interval', () => {
    const promotion = Promotion.create({
      id: 'promotion-1',
      billerId: 'biller-1',
      startDate: new Date('2026-12-10T00:00:00Z'),
      endDate: new Date('2026-12-11T00:00:00Z'),
      isActive: true,
    });
    const start = new Date('2026-12-10T00:00:00Z');
    const end = new Date('2026-12-11T00:00:00Z');
    expect(promotion.appliesTo('biller-1', start)).toBe(true);
    expect(promotion.appliesTo('biller-1', end)).toBe(false);
  });
});
