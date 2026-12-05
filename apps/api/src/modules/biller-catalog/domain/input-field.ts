import { DomainValidationError } from '../../../common/errors/domain.error.js';
import { DisplayName } from './value-objects/display-name.js';
import { InputFieldName } from './value-objects/input-field-name.js';
import { ValidationRegex } from './value-objects/validation-regex.js';

export interface InputFieldSnapshot {
  id: string;
  serviceId: string;
  name: string;
  label: string;
  validationRegex: string;
  isRequired: boolean;
  isActive: boolean;
}

export interface NewInputField {
  name: string;
  label: string;
  validationRegex: string;
  isRequired: boolean;
}

/** The field name is what customers submit, so it never changes. */
export interface InputFieldChanges {
  label?: string;
  validationRegex?: string;
  isRequired?: boolean;
  isActive?: boolean;
}

/** A field a customer must supply to pay a biller service. */
export class InputField {
  static validateNew(input: NewInputField): NewInputField {
    return {
      name: InputFieldName.create(input.name).value,
      label: DisplayName.create(input.label, 'label').value,
      validationRegex: ValidationRegex.create(input.validationRegex).value,
      isRequired: input.isRequired,
    };
  }

  static validateChanges(changes: InputFieldChanges): InputFieldChanges {
    return {
      ...changes,
      ...(changes.label === undefined
        ? {}
        : { label: DisplayName.create(changes.label, 'label').value }),
      ...(changes.validationRegex === undefined
        ? {}
        : {
            validationRegex: ValidationRegex.create(changes.validationRegex)
              .value,
          }),
    };
  }

  /** Field names are the request keys customers send, so they are unique per service. */
  static assertUniqueNames(fields: readonly NewInputField[]): void {
    const names = new Set<string>();

    for (const field of fields) {
      if (names.has(field.name)) {
        throw new DomainValidationError(
          'Input field names must be unique within a service',
          'CATALOG_DUPLICATE_INPUT_FIELD',
          { field: 'inputFields' },
        );
      }
      names.add(field.name);
    }
  }
}
