import { DomainValidationError } from '../../../../common/errors/domain.error.js';

const INPUT_FIELD_NAME = /^[a-z][a-zA-Z0-9_]{0,49}$/;

/** The field name is what customers submit, so it is immutable after creation. */
export class InputFieldName {
  private constructor(readonly value: string) {}

  static create(value: string): InputFieldName {
    if (!INPUT_FIELD_NAME.test(value)) {
      throw new DomainValidationError(
        'Input field name must start with a lowercase letter and contain only letters, digits and _ (max 50 characters)',
        'CATALOG_INVALID_INPUT_FIELD_NAME',
        { field: 'name' },
      );
    }

    return new InputFieldName(value);
  }
}
