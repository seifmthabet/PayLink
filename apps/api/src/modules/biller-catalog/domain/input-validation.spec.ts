import { DomainValidationError } from '../../../common/errors/domain.error.js';
import {
  MAX_INPUT_VALUE_LENGTH,
  SubmittedInputFields,
  type InputFieldRule,
} from './input-validation.js';

const meter: InputFieldRule = {
  name: 'meterNumber',
  label: 'Meter number',
  validationRegex: '^\\d{8,12}$',
  isRequired: true,
};

const phone: InputFieldRule = {
  name: 'phone',
  label: 'Phone',
  // E.164: a plus sign, then 8 to 15 digits, not starting with 0 (decision D2-116).
  validationRegex: '^\\+[1-9]\\d{7,14}$',
  isRequired: false,
};

const codes = (rules: InputFieldRule[], submitted: unknown) =>
  SubmittedInputFields.check(rules, submitted).map(
    (violation) => `${violation.field}:${violation.code}`,
  );

describe('SubmittedInputFields', () => {
  describe('valid input', () => {
    it('accepts a value that matches the pattern', () => {
      expect(
        SubmittedInputFields.check([meter], { meterNumber: '12345678' }),
      ).toEqual([]);
    });

    it('accepts a service with no input fields and an empty object', () => {
      expect(SubmittedInputFields.check([], {})).toEqual([]);
    });

    it('accepts an E.164 phone number', () => {
      expect(
        SubmittedInputFields.check([phone], { phone: '+201001234567' }),
      ).toEqual([]);
    });
  });

  describe('required and optional fields', () => {
    it('reports a missing required field', () => {
      expect(codes([meter], {})).toEqual(['meterNumber:REQUIRED']);
    });

    it('treats null like a missing value', () => {
      expect(codes([meter], { meterNumber: null })).toEqual([
        'meterNumber:REQUIRED',
      ]);
    });

    it('treats a blank required value as missing', () => {
      expect(codes([meter], { meterNumber: '   ' })).toEqual([
        'meterNumber:REQUIRED',
      ]);
    });

    it('allows an optional field to be missing', () => {
      expect(codes([meter, phone], { meterNumber: '12345678' })).toEqual([]);
    });

    it('still validates an optional field when it is sent', () => {
      expect(
        codes([meter, phone], { meterNumber: '12345678', phone: '0100' }),
      ).toEqual(['phone:INVALID_FORMAT']);
    });
  });

  describe('pattern matching', () => {
    it('rejects a value that does not match', () => {
      expect(codes([meter], { meterNumber: '1234' })).toEqual([
        'meterNumber:INVALID_FORMAT',
      ]);
      expect(codes([meter], { meterNumber: 'abcdefgh' })).toEqual([
        'meterNumber:INVALID_FORMAT',
      ]);
    });

    it('requires the WHOLE value to match, even when the admin pattern has no anchors', () => {
      const unanchored: InputFieldRule = {
        ...meter,
        validationRegex: '\\d{8}',
      };

      expect(codes([unanchored], { meterNumber: '12345678' })).toEqual([]);
      expect(codes([unanchored], { meterNumber: 'x12345678' })).toEqual([
        'meterNumber:INVALID_FORMAT',
      ]);
      expect(codes([unanchored], { meterNumber: '123456789' })).toEqual([
        'meterNumber:INVALID_FORMAT',
      ]);
    });

    it('applies the whole-value rule to every branch of an alternation', () => {
      const either: InputFieldRule = { ...meter, validationRegex: 'abc|def' };

      expect(codes([either], { meterNumber: 'def' })).toEqual([]);
      expect(codes([either], { meterNumber: 'abcdef' })).toEqual([
        'meterNumber:INVALID_FORMAT',
      ]);
    });

    it('fails closed when a stored pattern cannot compile', () => {
      const broken: InputFieldRule = { ...meter, validationRegex: '(' };

      expect(codes([broken], { meterNumber: '12345678' })).toEqual([
        'meterNumber:INVALID_FORMAT',
      ]);
    });
  });

  describe('value type and size', () => {
    it('rejects a number: values are strings', () => {
      expect(codes([meter], { meterNumber: 12345678 })).toEqual([
        'meterNumber:INVALID_TYPE',
      ]);
    });

    it('rejects an object or array value', () => {
      expect(codes([meter], { meterNumber: ['1'] })).toEqual([
        'meterNumber:INVALID_TYPE',
      ]);
      expect(codes([meter], { meterNumber: {} })).toEqual([
        'meterNumber:INVALID_TYPE',
      ]);
    });

    it('rejects a value over the length cap without running the pattern', () => {
      const accepts: InputFieldRule = { ...meter, validationRegex: '.*' };

      expect(
        codes([accepts], {
          meterNumber: 'x'.repeat(MAX_INPUT_VALUE_LENGTH + 1),
        }),
      ).toEqual(['meterNumber:TOO_LONG']);
      expect(
        codes([accepts], { meterNumber: 'x'.repeat(MAX_INPUT_VALUE_LENGTH) }),
      ).toEqual([]);
    });
  });

  describe('unknown fields', () => {
    it('rejects a field the service does not define', () => {
      expect(codes([meter], { meterNumber: '12345678', extra: 'x' })).toEqual([
        'extra:UNKNOWN_FIELD',
      ]);
    });

    it('flags a __proto__ key from a JSON body as unknown', () => {
      const body = JSON.parse('{"meterNumber":"12345678","__proto__":"x"}');

      expect(codes([meter], body)).toEqual(['__proto__:UNKNOWN_FIELD']);
    });

    it('does not read inherited properties for a field named like one', () => {
      const tricky: InputFieldRule = { ...meter, name: 'constructor' };

      expect(codes([tricky], {})).toEqual(['constructor:REQUIRED']);
    });
  });

  describe('input that is not an object', () => {
    it.each([[null], [undefined], ['text'], [42], [['a']]])(
      'rejects %j',
      (value) => {
        expect(codes([meter], value)).toEqual(['inputs:INVALID_TYPE']);
      },
    );
  });

  describe('reporting', () => {
    it('reports every problem at once, with a customer-readable message', () => {
      const violations = SubmittedInputFields.check([meter, phone], {
        phone: 'nope',
        extra: 'x',
      });

      expect(violations.map((v) => `${v.field}:${v.code}`).sort()).toEqual([
        'extra:UNKNOWN_FIELD',
        'meterNumber:REQUIRED',
        'phone:INVALID_FORMAT',
      ]);
      expect(violations.find((v) => v.field === 'meterNumber')?.message).toBe(
        'Meter number is required',
      );
    });
  });

  describe('assertValid', () => {
    it('does not throw for valid input', () => {
      expect(() =>
        SubmittedInputFields.assertValid([meter], { meterNumber: '12345678' }),
      ).not.toThrow();
    });

    it('throws a DomainValidationError carrying every violation', () => {
      let thrown: unknown;
      try {
        SubmittedInputFields.assertValid([meter, phone], { phone: 'nope' });
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(DomainValidationError);
      expect(thrown).toMatchObject({
        kind: 'VALIDATION',
        code: 'CATALOG_INVALID_INPUT_FIELDS',
        details: {
          violations: [
            expect.objectContaining({ field: 'meterNumber', code: 'REQUIRED' }),
            expect.objectContaining({ field: 'phone', code: 'INVALID_FORMAT' }),
          ],
        },
      });
    });
  });
});
