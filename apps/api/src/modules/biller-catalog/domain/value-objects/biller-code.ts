import { DomainValidationError } from '../../../../common/errors/domain.error.js';

const BILLER_CODE = /^[A-Z][A-Z0-9_]{1,49}$/;

/**
 * A biller code is the stable public identifier and is immutable after creation.
 */
export class BillerCode {
  private constructor(readonly value: string) {}

  static create(value: string): BillerCode {
    const trimmed = value.trim();

    if (!BILLER_CODE.test(trimmed)) {
      throw new DomainValidationError(
        'Biller code must start with an uppercase letter and contain only uppercase letters, digits and _ (2-50 characters)',
        'CATALOG_INVALID_BILLER_CODE',
        { field: 'code' },
      );
    }

    return new BillerCode(trimmed);
  }
}
