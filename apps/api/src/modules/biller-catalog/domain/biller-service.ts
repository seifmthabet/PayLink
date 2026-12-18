import type { AmountMode } from './amount-mode.js';
import { AmountRange } from './value-objects/amount-range.js';
import { DisplayName } from './value-objects/display-name.js';
import { InputField } from './input-field.js';
import type { InputFieldSnapshot, NewInputField } from './input-field.js';
import type { ServiceCategory } from './service-category.js';
import { ServiceCode } from './value-objects/service-code.js';

export interface BillerServiceSnapshot {
  id: string;
  billerId: string;
  code: string;
  name: string;
  category: ServiceCategory;
  amountMode: AmountMode;
  minAmount: string;
  maxAmount: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface BillerServiceWithFieldsSnapshot extends BillerServiceSnapshot {
  inputFields: InputFieldSnapshot[];
}

export interface NewService {
  code: string;
  name: string;
  category: ServiceCategory;
  amountMode?: AmountMode;
  minAmount: string;
  maxAmount: string;
  inputFields: NewInputField[];
}

export interface ServiceChanges {
  name?: string;
  category?: ServiceCategory;
  amountMode?: AmountMode;
  minAmount?: string;
  maxAmount?: string;
  isActive?: boolean;
}

/**
 * A service offered under a biller, with the exact amount interval it accepts.
 */
export class BillerService {
  static validateNew(input: NewService): NewService {
    const range = AmountRange.create(input.minAmount, input.maxAmount);
    const fields = input.inputFields.map((field) =>
      InputField.validateNew(field),
    );
    InputField.assertUniqueNames(fields);

    return {
      code: ServiceCode.create(input.code).value,
      name: DisplayName.create(input.name).value,
      category: input.category,
      amountMode: input.amountMode ?? 'fixed',
      ...range.toAmounts(),
      inputFields: fields,
    };
  }

  /**
   * Validates a partial update against the stored interval. A caller may send
   * only one limit; the other one still participates in the range rule.
   */
  static validateChanges(
    changes: ServiceChanges,
    current: {
      minAmount: string;
      maxAmount: string;
      amountMode?: AmountMode;
    },
  ): ServiceChanges {
    const touchesAmounts =
      changes.minAmount !== undefined || changes.maxAmount !== undefined;
    const range = touchesAmounts
      ? AmountRange.apply(current, changes)
      : undefined;

    return {
      ...changes,
      ...(changes.name === undefined
        ? {}
        : { name: DisplayName.create(changes.name).value }),
      ...(range === undefined ? {} : range.toAmounts()),
    };
  }
}
