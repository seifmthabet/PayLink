import { describe, expect, it } from 'vitest';

import { DomainError } from './domain-error';
import {
  CurrencyMismatchError,
  InvalidCurrencyError,
  InvalidMoneyAmountError,
  InvalidMoneyFactorError,
  InvalidRoundingScaleError,
} from './money-errors';

class TestDomainError extends DomainError {
  readonly code = 'TEST_DOMAIN_ERROR';

  constructor(message: string) {
    super(message);
  }
}

describe('DomainError', () => {
  it('is an Error with a stable code and subclass name', () => {
    const error = new TestDomainError('something went wrong');

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(DomainError);
    expect(error.name).toBe('TestDomainError');
    expect(error.message).toBe('something went wrong');
    expect(error.code).toBe('TEST_DOMAIN_ERROR');
  });
});

describe('InvalidMoneyAmountError', () => {
  it('exposes the offending amount and reason', () => {
    const error = new InvalidMoneyAmountError(10.5, 'must be a string');

    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe('INVALID_MONEY_AMOUNT');
    expect(error.amount).toBe(10.5);
    expect(error.reason).toBe('must be a string');
    expect(error.message).toContain('must be a string');
  });
});

describe('InvalidMoneyFactorError', () => {
  it('exposes the offending factor and reason', () => {
    const error = new InvalidMoneyFactorError('abc', 'not a decimal');

    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe('INVALID_MONEY_FACTOR');
    expect(error.factor).toBe('abc');
    expect(error.reason).toBe('not a decimal');
    expect(error.message).toContain('not a decimal');
  });
});

describe('InvalidCurrencyError', () => {
  it('exposes the offending currency', () => {
    const error = new InvalidCurrencyError('EURO');

    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe('INVALID_CURRENCY');
    expect(error.currency).toBe('EURO');
    expect(error.message).toContain('EURO');
  });
});

describe('CurrencyMismatchError', () => {
  it('exposes the expected and actual currencies', () => {
    const error = new CurrencyMismatchError('EGP', 'USD');

    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe('CURRENCY_MISMATCH');
    expect(error.expected).toBe('EGP');
    expect(error.actual).toBe('USD');
    expect(error.message).toContain('EGP');
    expect(error.message).toContain('USD');
  });
});

describe('InvalidRoundingScaleError', () => {
  it('exposes the invalid scale', () => {
    const error = new InvalidRoundingScaleError(1.5);

    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe('INVALID_ROUNDING_SCALE');
    expect(error.scale).toBe(1.5);
    expect(error.message).toContain('1.5');
  });
});
