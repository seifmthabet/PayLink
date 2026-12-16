import { DomainValidationError } from '../../../common/errors/domain.error.js';
import { AmountRange } from './value-objects/amount-range.js';
import { BillerCode } from './value-objects/biller-code.js';
import { ServiceCode } from './value-objects/service-code.js';
import { InputFieldName } from './value-objects/input-field-name.js';
import { InputField } from './input-field.js';

describe('catalog domain rules', () => {
  describe('AmountRange', () => {
    it('normalizes valid limits to two decimals', () => {
      const range = AmountRange.create('5', '10000.5');

      expect(range.toAmounts()).toEqual({
        minAmount: '5.00',
        maxAmount: '10000.50',
      });
    });

    it('rejects a non-positive minimum', () => {
      expect(() => AmountRange.create('0', '10')).toThrow(
        DomainValidationError,
      );
    });

    it('rejects a minimum above the maximum', () => {
      expect(() => AmountRange.create('50', '10')).toThrow(
        DomainValidationError,
      );
    });

    it('rejects a decimal that Money cannot parse', () => {
      expect(() => AmountRange.create('not-money', '10')).toThrow(
        DomainValidationError,
      );
    });

    it('keeps the stored limit when an update only changes one side', () => {
      const range = AmountRange.apply(
        { minAmount: '5.00', maxAmount: '9000.00' },
        { minAmount: '10.50' },
      );

      expect(range.toAmounts()).toEqual({
        minAmount: '10.50',
        maxAmount: '9000.00',
      });
    });
  });

  describe('value objects', () => {
    it('accepts an uppercase biller code and trims it', () => {
      expect(BillerCode.create(' ELECTROCO ').value).toBe('ELECTROCO');
    });

    it('rejects a lowercase or too short biller code', () => {
      expect(() => BillerCode.create('lowercase')).toThrow(
        DomainValidationError,
      );
      expect(() => BillerCode.create('A')).toThrow(DomainValidationError);
    });

    it('accepts a lowercase service code and trims it', () => {
      expect(ServiceCode.create(' prepaid_card ').value).toBe('prepaid_card');
    });

    it('rejects an uppercase, too short or malformed service code', () => {
      expect(() => ServiceCode.create('Prepaid')).toThrow(DomainValidationError);
      expect(() => ServiceCode.create('a')).toThrow(DomainValidationError);
      expect(() => ServiceCode.create('pre paid')).toThrow(DomainValidationError);
    });

    it('accepts a camelCase input field name', () => {
      expect(InputFieldName.create('meterNumber').value).toBe('meterNumber');
    });

    it('rejects an input field name that starts with an uppercase letter', () => {
      expect(() => InputFieldName.create('MeterNumber')).toThrow(
        DomainValidationError,
      );
    });
  });

  describe('InputField', () => {
    const field = {
      name: 'meterNumber',
      label: 'Meter number',
      validationRegex: '^\\d{8,12}$',
      isRequired: true,
    };

    it('rejects duplicate field names within the same service', () => {
      expect(() => InputField.assertUniqueNames([field, field])).toThrow(
        DomainValidationError,
      );
    });

    it('rejects an invalid regular expression', () => {
      expect(() =>
        InputField.validateNew({ ...field, validationRegex: '(' }),
      ).toThrow(DomainValidationError);
    });
  });
});
