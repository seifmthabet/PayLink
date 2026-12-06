import { InvalidMoneyAmountError, Money } from '@repo/shared-kernel';
import { DomainValidationError } from '../../../../common/errors/domain.error.js';

export const LEDGER_AMOUNT_CURRENCY = 'EGP';
export const LEDGER_AMOUNT_SCALE = 2;

/** `NUMERIC(19,2)` keeps 17 digits before the decimal separator. */
const MAX_INTEGER_DIGITS = 17;

/**
 * A ledger entry amount backed by exact decimal arithmetic.
 *
 * Parsing enforces every value invariant the database also enforces:
 * a valid decimal string, exactly two decimal places, a value that fits
 * `NUMERIC(19,2)`, and a non-zero amount. The persisted form is always the
 * canonical fixed-scale string, so the adapter never hands PostgreSQL a value
 * it would silently round.
 */
export class LedgerAmount {
  private constructor(private readonly money: Money) {}

  static parse(amount: string): LedgerAmount {
    let exact: Money;

    try {
      exact = new Money(amount, LEDGER_AMOUNT_CURRENCY);
    } catch (error) {
      if (!(error instanceof InvalidMoneyAmountError)) {
        throw error;
      }

      throw new DomainValidationError(
        'Ledger entry amounts must be valid decimal strings.',
        'INVALID_LEDGER_ENTRY_AMOUNT',
      );
    }

    const quantized = exact.round(LEDGER_AMOUNT_SCALE);
    if (!exact.equals(quantized)) {
      throw new DomainValidationError(
        'Ledger entry amounts cannot contain fractions of a minor unit.',
        'INVALID_LEDGER_ENTRY_PRECISION',
      );
    }

    const normalized = quantized.toFixed(LEDGER_AMOUNT_SCALE);
    const integerPart = normalized.replace(/^-/, '').split('.')[0] ?? '';
    if (integerPart.replace(/^0+/, '').length > MAX_INTEGER_DIGITS) {
      throw new DomainValidationError(
        'Ledger entry amounts must fit NUMERIC(19,2).',
        'LEDGER_ENTRY_AMOUNT_OUT_OF_RANGE',
      );
    }

    if (quantized.isZero()) {
      throw new DomainValidationError(
        'Ledger entry amounts must not be zero.',
        'LEDGER_ENTRY_AMOUNT_MUST_BE_NONZERO',
      );
    }

    return new LedgerAmount(quantized);
  }

  static zero(): LedgerAmount {
    return new LedgerAmount(new Money('0.00', LEDGER_AMOUNT_CURRENCY));
  }

  add(other: LedgerAmount): LedgerAmount {
    return new LedgerAmount(this.money.add(other.money));
  }

  isZero(): boolean {
    return this.money.isZero();
  }

  toFixed(): string {
    return this.money.toFixed(LEDGER_AMOUNT_SCALE);
  }
}
