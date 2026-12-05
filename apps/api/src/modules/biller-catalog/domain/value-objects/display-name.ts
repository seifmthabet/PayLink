import { DomainValidationError } from '../../../../common/errors/domain.error.js';

/** A human-readable name or label: trimmed, 1-200 characters. */
export class DisplayName {
  private constructor(readonly value: string) {}

  static create(value: string, field = 'name'): DisplayName {
    const trimmed = value.trim();

    if (trimmed.length === 0 || trimmed.length > 200) {
      throw new DomainValidationError(
        'Name must be between 1 and 200 characters',
        'CATALOG_INVALID_NAME',
        { field },
      );
    }

    return new DisplayName(trimmed);
  }
}
