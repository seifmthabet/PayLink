import { Money } from '@repo/shared-kernel';
import { DomainValidationError } from '../../../../common/errors/domain.error.js';

const CURRENCY = 'EGP';
const ZERO = new Money('0', CURRENCY);

function parseMoney(value: string, field: string): Money {
  try {
    return new Money(value, CURRENCY);
  } catch {
    throw new DomainValidationError(
      `${field} must be a decimal amount`,
      'CATALOG_INVALID_AMOUNT',
      { field },
    );
  }
}

/**
 * The allowed amount interval for a biller service.
 * Both limits are exact decimals and the currency is fixed for the catalog.
 */
export class AmountRange {
  private constructor(
    readonly min: Money,
    readonly max: Money,
  ) {}

  static create(minAmount: string, maxAmount: string): AmountRange {
    const min = parseMoney(minAmount, 'minAmount');
    const max = parseMoney(maxAmount, 'maxAmount');

    if (min.compare(ZERO) <= 0) {
      throw new DomainValidationError(
        'minAmount must be above 0',
        'CATALOG_INVALID_AMOUNT_RANGE',
        { field: 'minAmount' },
      );
    }

    if (min.compare(max) > 0) {
      throw new DomainValidationError(
        'minAmount must not exceed maxAmount',
        'CATALOG_INVALID_AMOUNT_RANGE',
        { field: 'minAmount' },
      );
    }

    return new AmountRange(min, max);
  }

  /**
   * Applies a partial update to an existing interval, so a caller cannot move a
   * single limit outside the range of the other one.
   */
  static apply(
    current: { minAmount: string; maxAmount: string },
    changes: { minAmount?: string; maxAmount?: string },
  ): AmountRange {
    return AmountRange.create(
      changes.minAmount ?? current.minAmount,
      changes.maxAmount ?? current.maxAmount,
    );
  }

  toAmounts(): { minAmount: string; maxAmount: string } {
    return {
      minAmount: this.min.toFixed(2),
      maxAmount: this.max.toFixed(2),
    };
  }
}
