import Decimal from 'decimal.js';

import type { DomainError } from '../errors/domain-error';
import {
  CurrencyMismatchError,
  InvalidCurrencyError,
  InvalidMoneyAmountError,
  InvalidMoneyFactorError,
  InvalidRoundingScaleError,
} from '../errors/money-errors';

const DEFAULT_SCALE = 2;
const MAX_SCALE = 40;

/**
 * Money uses its own decimal.js clone so the package never mutates the global
 * decimal.js configuration used by other code in the process.
 */
const DecimalValue = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -9,
  toExpPos: 21,
});

const DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;

type DecimalInputError = new (value: unknown, reason: string) => DomainError;

function parseDecimal(value: unknown, ErrorType: DecimalInputError): Decimal {
  if (typeof value !== 'string') {
    throw new ErrorType(value, 'must be a string');
  }

  const trimmed = value.trim();

  if (trimmed.length === 0) {
    throw new ErrorType(value, 'must not be empty');
  }

  if (!DECIMAL_PATTERN.test(trimmed)) {
    throw new ErrorType(value, 'must be a decimal string');
  }

  const decimal = new DecimalValue(trimmed);

  if (!decimal.isFinite()) {
    throw new ErrorType(value, 'must be finite');
  }

  return decimal;
}

function normalizeCurrency(currency: unknown): string {
  if (typeof currency !== 'string') {
    throw new InvalidCurrencyError(currency);
  }

  const normalized = currency.trim().toUpperCase();

  if (!CURRENCY_PATTERN.test(normalized)) {
    throw new InvalidCurrencyError(currency);
  }

  return normalized;
}

function validateScale(scale: number): void {
  if (!Number.isInteger(scale) || scale < 0 || scale > MAX_SCALE) {
    throw new InvalidRoundingScaleError(scale);
  }
}

/**
 * Immutable exact-decimal money value object.
 *
 * Monetary inputs are strings only: no `number` or float conversion is
 * accepted, so callers cannot accidentally introduce binary floating-point
 * error. Arithmetic preserves the exact decimal value; use {@link round} to
 * quantize explicitly.
 */
export class Money {
  readonly #amount: Decimal;

  readonly currency: string;

  constructor(amount: string, currency: string) {
    this.#amount = parseDecimal(amount, InvalidMoneyAmountError);
    this.currency = normalizeCurrency(currency);
    Object.freeze(this);
  }

  /** Canonical decimal string, for example `"10.5"`. */
  get amount(): string {
    return this.#amount.toString();
  }

  add(other: Money): Money {
    this.assertSameCurrency(other);
    return this.create(this.#amount.plus(other.#amount));
  }

  subtract(other: Money): Money {
    this.assertSameCurrency(other);
    return this.create(this.#amount.minus(other.#amount));
  }

  multiply(factor: string): Money {
    const decimalFactor = parseDecimal(factor, InvalidMoneyFactorError);
    return this.create(this.#amount.times(decimalFactor));
  }

  /**
   * Rounds to `scale` decimal places using ROUND_HALF_UP (half away from zero).
   */
  round(scale: number = DEFAULT_SCALE): Money {
    validateScale(scale);
    return this.create(
      this.#amount.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP),
    );
  }

  /** Formats for display without changing the stored value. */
  toFixed(scale: number = DEFAULT_SCALE): string {
    validateScale(scale);
    return this.#amount.toFixed(scale);
  }

  equals(other: Money): boolean {
    return (
      other instanceof Money &&
      this.currency === other.currency &&
      this.#amount.equals(other.#amount)
    );
  }

  compare(other: Money): -1 | 0 | 1 {
    this.assertSameCurrency(other);
    return this.#amount.comparedTo(other.#amount) as -1 | 0 | 1;
  }

  isGreaterThan(other: Money): boolean {
    return this.compare(other) > 0;
  }

  isLessThan(other: Money): boolean {
    return this.compare(other) < 0;
  }

  isZero(): boolean {
    return this.#amount.isZero();
  }

  isNegative(): boolean {
    return this.#amount.isNegative();
  }

  toJSON(): { amount: string; currency: string } {
    return { amount: this.amount, currency: this.currency };
  }

  toString(): string {
    return this.amount;
  }

  private create(amount: Decimal): Money {
    return new Money(amount.toString(), this.currency);
  }

  private assertSameCurrency(other: Money): void {
    if (this.currency !== other.currency) {
      throw new CurrencyMismatchError(this.currency, other.currency);
    }
  }
}
