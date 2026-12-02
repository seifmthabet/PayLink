import { describe, expect, it } from 'vitest';

import {
  CurrencyMismatchError,
  InvalidCurrencyError,
  InvalidMoneyAmountError,
  InvalidMoneyFactorError,
  InvalidRoundingScaleError,
} from '../errors/money-errors';
import { Money } from './money';

const egp = (amount: string): Money => new Money(amount, 'EGP');

describe('Money construction', () => {
  it('accepts decimal strings and canonicalizes them', () => {
    expect(new Money('10.50', 'EGP').toString()).toBe('10.5');
    expect(new Money('010.500', 'EGP').toString()).toBe('10.5');
    expect(new Money('+5', 'EGP').toString()).toBe('5');
    expect(new Money('-0', 'EGP').toString()).toBe('0');
    expect(new Money('1e3', 'EGP').toString()).toBe('1000');
    expect(new Money('.5', 'EGP').toString()).toBe('0.5');
  });

  it.each([10.5, 0, null, undefined, {}, [], true])(
    'rejects non-string amount %p',
    (amount) => {
      expect(() => new Money(amount as unknown as string, 'EGP')).toThrow(
        InvalidMoneyAmountError,
      );
    },
  );

  it.each([
    '',
    '   ',
    'abc',
    'NaN',
    'Infinity',
    '-Infinity',
    '1,000',
    '0x1f',
    '1_000',
    '1.2.3',
    '1e90000000000000000',
  ])('rejects invalid amount string %p', (amount) => {
    expect(() => new Money(amount, 'EGP')).toThrow(InvalidMoneyAmountError);
  });

  it('rejects numbers at compile time', () => {
    // @ts-expect-error Money amounts must be strings
    expect(() => new Money(10.5, 'EGP')).toThrow(InvalidMoneyAmountError);
  });

  it('normalizes and validates the currency', () => {
    expect(new Money('1', 'egp').currency).toBe('EGP');
    expect(new Money('1', ' EGP ').currency).toBe('EGP');
  });

  it.each(['', 'EURO', 'E1', 'US', 123])(
    'rejects invalid currency %p',
    (currency) => {
      expect(() => new Money('1', currency as unknown as string)).toThrow(
        InvalidCurrencyError,
      );
    },
  );

  it('is immutable', () => {
    const money = new Money('10.50', 'EGP');

    expect(Object.isFrozen(money)).toBe(true);
    expect(() => {
      (money as unknown as { currency: string }).currency = 'USD';
    }).toThrow(TypeError);
  });
});

describe('Money serialization', () => {
  it('exposes the canonical amount as a string', () => {
    const money = new Money('10.50', 'EGP');

    expect(money.amount).toBe('10.5');
    expect(money.toString()).toBe('10.5');
  });

  it('formats to a fixed number of decimal places', () => {
    const money = new Money('10.50', 'EGP');

    expect(money.toFixed()).toBe('10.50');
    expect(money.toFixed(0)).toBe('11');
    expect(money.toFixed(3)).toBe('10.500');
  });

  it('serializes amount and currency together', () => {
    const money = new Money('10.50', 'EGP');

    expect(money.toJSON()).toEqual({ amount: '10.5', currency: 'EGP' });
    expect(JSON.stringify(money)).toBe('{"amount":"10.5","currency":"EGP"}');
  });
});

describe('Money addition and subtraction', () => {
  it('adds exact decimal strings without float drift', () => {
    expect(egp('0.1').add(egp('0.2')).toString()).toBe('0.3');
    expect(egp('10.50').add(egp('2.25')).toString()).toBe('12.75');
  });

  it('subtracts exact decimal strings', () => {
    expect(egp('10.50').subtract(egp('2.25')).toString()).toBe('8.25');
    expect(egp('1').subtract(egp('2')).toString()).toBe('-1');
  });

  it('rejects mixed currencies', () => {
    expect(() => egp('1').add(new Money('1', 'USD'))).toThrow(
      CurrencyMismatchError,
    );
    expect(() => egp('1').subtract(new Money('1', 'USD'))).toThrow(
      CurrencyMismatchError,
    );
  });

  it('returns a new immutable value and leaves the operands unchanged', () => {
    const original = egp('10.50');
    const result = original.add(egp('1.25'));

    expect(original.toString()).toBe('10.5');
    expect(result).not.toBe(original);
    expect(result.toString()).toBe('11.75');
    expect(result.currency).toBe('EGP');
    expect(Object.isFrozen(result)).toBe(true);
  });
});

describe('Money multiplication', () => {
  it('multiplies by an exact decimal factor', () => {
    expect(egp('10.50').multiply('1.5').toString()).toBe('15.75');
    expect(egp('2').multiply('0.5').toString()).toBe('1');
  });

  it('does not round implicitly', () => {
    expect(egp('10.005').multiply('1').toString()).toBe('10.005');
  });

  it('supports negative factors', () => {
    expect(egp('10').multiply('-0.5').toString()).toBe('-5');
  });

  it('rejects non-string factors', () => {
    // @ts-expect-error factors must be strings
    expect(() => egp('10').multiply(1.5)).toThrow(InvalidMoneyFactorError);
  });

  it.each(['', 'abc', 'NaN', 'Infinity', '1,5', '1e90000000000000000'])(
    'rejects invalid factor %p',
    (factor) => {
      expect(() => egp('10').multiply(factor)).toThrow(
        InvalidMoneyFactorError,
      );
    },
  );

  it('preserves currency and immutability', () => {
    const original = egp('10');
    const result = original.multiply('2');

    expect(original.toString()).toBe('10');
    expect(result.currency).toBe('EGP');
    expect(Object.isFrozen(result)).toBe(true);
  });
});

describe('Money rounding', () => {
  it.each<[string, number, string]>([
    ['2.344', 2, '2.34'],
    ['2.345', 2, '2.35'],
    ['2.355', 2, '2.36'],
    ['-2.344', 2, '-2.34'],
    ['-2.345', 2, '-2.35'],
    ['1.005', 2, '1.01'],
    ['0.004', 2, '0.00'],
    ['0.005', 2, '0.01'],
    ['2.5', 0, '3'],
    ['-2.5', 0, '-3'],
    ['1.2345', 3, '1.235'],
  ])('rounds %s to scale %i as %s', (amount, scale, expected) => {
    expect(egp(amount).round(scale).toFixed(scale)).toBe(expected);
  });

  it('defaults to scale 2', () => {
    expect(egp('2.345').round().toFixed(2)).toBe('2.35');
  });

  it('is idempotent', () => {
    const once = egp('2.345').round(2);

    expect(once.round(2).toString()).toBe(once.toString());
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 41])(
    'rejects invalid scale %p',
    (scale) => {
      expect(() => egp('1').round(scale)).toThrow(InvalidRoundingScaleError);
    },
  );

  it('preserves currency and immutability', () => {
    const original = egp('2.345');
    const rounded = original.round(2);

    expect(original.toString()).toBe('2.345');
    expect(rounded.currency).toBe('EGP');
    expect(Object.isFrozen(rounded)).toBe(true);
  });
});

describe('Money comparison', () => {
  it('compares amounts in the same currency', () => {
    expect(egp('10.50').equals(egp('10.5'))).toBe(true);
    expect(egp('10.50').equals(egp('10.51'))).toBe(false);
    expect(egp('10.50').compare(egp('10.5'))).toBe(0);
    expect(egp('10.51').compare(egp('10.50'))).toBe(1);
    expect(egp('10.49').compare(egp('10.50'))).toBe(-1);
    expect(egp('10.51').isGreaterThan(egp('10.50'))).toBe(true);
    expect(egp('10.49').isLessThan(egp('10.50'))).toBe(true);
  });

  it('does not consider different currencies equal', () => {
    expect(egp('10.50').equals(new Money('10.50', 'USD'))).toBe(false);
  });

  it('rejects ordering across currencies', () => {
    expect(() => egp('1').compare(new Money('1', 'USD'))).toThrow(
      CurrencyMismatchError,
    );
    expect(() => egp('1').isGreaterThan(new Money('1', 'USD'))).toThrow(
      CurrencyMismatchError,
    );
    expect(() => egp('1').isLessThan(new Money('1', 'USD'))).toThrow(
      CurrencyMismatchError,
    );
  });

  it('detects zero and negative values', () => {
    expect(egp('0').isZero()).toBe(true);
    expect(egp('-0').isZero()).toBe(true);
    expect(egp('0.01').isZero()).toBe(false);
    expect(egp('-0.01').isNegative()).toBe(true);
    expect(egp('0').isNegative()).toBe(false);
  });
});
