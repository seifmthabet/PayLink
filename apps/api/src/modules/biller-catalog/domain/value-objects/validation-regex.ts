import { DomainValidationError } from '../../../../common/errors/domain.error.js';

/** A regular expression used to validate a customer-supplied input field. */
export class ValidationRegex {
  private constructor(readonly value: string) {}

  static create(value: string): ValidationRegex {
    if (value.length === 0 || value.length > 500) {
      throw new DomainValidationError(
        'validationRegex must be between 1 and 500 characters',
        'CATALOG_INVALID_VALIDATION_REGEX',
        { field: 'validationRegex' },
      );
    }

    try {
      new RegExp(value);
    } catch {
      throw new DomainValidationError(
        'validationRegex must be a valid regular expression',
        'CATALOG_INVALID_VALIDATION_REGEX',
        { field: 'validationRegex' },
      );
    }

    return new ValidationRegex(value);
  }
}
