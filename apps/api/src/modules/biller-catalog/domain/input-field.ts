import { DomainValidationError } from '../../../common/errors/domain.error.js';
import { DisplayName } from './value-objects/display-name.js';
import { InputFieldName } from './value-objects/input-field-name.js';
import { ValidationRegex } from './value-objects/validation-regex.js';

export type InputFieldType = 'string' | 'number';
export const INPUT_FIELD_TYPES = ['string', 'number'] as const;

export interface InputFieldSnapshot {
  id: string;
  serviceId: string;
  name: string;
  label: string;
  type: InputFieldType;
  validationRegex: string;
  minLength: number | null;
  maxLength: number | null;
  isRequired: boolean;
  isActive: boolean;
}

export interface NewInputField {
  name: string;
  label: string;
  type?: InputFieldType;
  validationRegex: string;
  minLength?: number | null;
  maxLength?: number | null;
  isRequired: boolean;
}

/** The field name is what customers submit, so it never changes. */
export interface InputFieldChanges {
  label?: string;
  type?: InputFieldType;
  validationRegex?: string;
  minLength?: number | null;
  maxLength?: number | null;
  isRequired?: boolean;
  isActive?: boolean;
}

/** A field a customer must supply to pay a biller service. */
export class InputField {
  static validateNew(input: NewInputField): NewInputField {
    assertLengthRange(input.minLength ?? null, input.maxLength ?? null);
    return {
      name: InputFieldName.create(input.name).value,
      label: DisplayName.create(input.label, 'label').value,
      type: input.type ?? 'string',
      validationRegex: ValidationRegex.create(input.validationRegex).value,
      minLength: input.minLength ?? null,
      maxLength: input.maxLength ?? null,
      isRequired: input.isRequired,
    };
  }

  static validateChanges(changes: InputFieldChanges): InputFieldChanges {
    assertLengthRange(
      changes.minLength === undefined ? null : changes.minLength,
      changes.maxLength === undefined ? null : changes.maxLength,
    );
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

function assertLengthRange(
  minLength: number | null,
  maxLength: number | null,
): void {
  if (minLength !== null && (!Number.isInteger(minLength) || minLength < 1)) {
    throw new DomainValidationError(
      'minLength must be a positive integer',
      'CATALOG_INVALID_INPUT_LENGTH',
      { field: 'minLength' },
    );
  }
  if (maxLength !== null && (!Number.isInteger(maxLength) || maxLength < 1)) {
    throw new DomainValidationError(
      'maxLength must be a positive integer',
      'CATALOG_INVALID_INPUT_LENGTH',
      { field: 'maxLength' },
    );
  }
  if (minLength !== null && maxLength !== null && minLength > maxLength) {
    throw new DomainValidationError(
      'minLength must not exceed maxLength',
      'CATALOG_INVALID_INPUT_LENGTH',
      { field: 'minLength' },
    );
  }
}
