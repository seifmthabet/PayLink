import {
  createBillerSchema,
  createServiceSchema,
  updateBillerSchema,
  updateServiceSchema,
} from './catalog.schemas.js';

const validService = {
  code: 'electricity',
  name: 'Electricity bill',
  category: 'ELECTRICITY',
  minAmount: '5.00',
  maxAmount: '10000.00',
};

describe('catalog request schemas', () => {
  describe('createBillerSchema', () => {
    it('accepts a valid biller', () => {
      const result = createBillerSchema.safeParse({
        code: 'ELECTROCO',
        name: 'ElectroCo',
        protocol: 'REST_JSON',
      });
      expect(result.success).toBe(true);
    });

    it.each(['electroco', 'E', 'ELECTRO CO'])('rejects the code %s', (code) => {
      const result = createBillerSchema.safeParse({
        code,
        name: 'ElectroCo',
        protocol: 'REST_JSON',
      });
      expect(result.success).toBe(false);
    });

    it('rejects unknown keys instead of ignoring them', () => {
      const result = createBillerSchema.safeParse({
        code: 'ELECTROCO',
        name: 'ElectroCo',
        protocol: 'REST_JSON',
        isActve: false,
      });
      expect(result.success).toBe(false);
    });
  });

  describe('updateBillerSchema', () => {
    it('rejects an empty body', () => {
      expect(updateBillerSchema.safeParse({}).success).toBe(false);
    });

    it('does not allow the code to be changed', () => {
      expect(updateBillerSchema.safeParse({ code: 'NEW' }).success).toBe(false);
    });
  });

  describe('createServiceSchema', () => {
    it('defaults inputFields to an empty list', () => {
      const result = createServiceSchema.parse(validService);
      expect(result.inputFields).toEqual([]);
    });

    it('requires a valid service code', () => {
      expect(
        createServiceSchema.safeParse({ ...validService, code: 'Electricity' })
          .success,
      ).toBe(false);
      expect(
        createServiceSchema.safeParse({ ...validService, code: 'electricity' })
          .success,
      ).toBe(true);
    });

    it('accepts amounts as decimal strings and rejects numbers', () => {
      expect(
        createServiceSchema.safeParse({ ...validService, minAmount: 5 })
          .success,
      ).toBe(false);
      expect(
        createServiceSchema.safeParse({ ...validService, minAmount: '5.5' })
          .success,
      ).toBe(true);
    });

    it('rejects more than 2 decimals', () => {
      expect(
        createServiceSchema.safeParse({ ...validService, minAmount: '5.001' })
          .success,
      ).toBe(false);
    });

    it('rejects min above max, comparing exactly', () => {
      expect(
        createServiceSchema.safeParse({
          ...validService,
          minAmount: '10.01',
          maxAmount: '10.00',
        }).success,
      ).toBe(false);
      expect(
        createServiceSchema.safeParse({
          ...validService,
          minAmount: '10.00',
          maxAmount: '10',
        }).success,
      ).toBe(true);
    });

    it('rejects a zero minimum', () => {
      expect(
        createServiceSchema.safeParse({ ...validService, minAmount: '0.00' })
          .success,
      ).toBe(false);
    });

    it('rejects an invalid regular expression in an input field', () => {
      const result = createServiceSchema.safeParse({
        ...validService,
        inputFields: [
          { name: 'meterNumber', label: 'Meter', validationRegex: '(' },
        ],
      });
      expect(result.success).toBe(false);
    });

    it('rejects duplicate input field names', () => {
      const field = {
        name: 'meterNumber',
        label: 'Meter',
        validationRegex: '^\\d+$',
      };
      expect(
        createServiceSchema.safeParse({
          ...validService,
          inputFields: [field, field],
        }).success,
      ).toBe(false);
    });

    it('makes input fields required by default', () => {
      const result = createServiceSchema.parse({
        ...validService,
        inputFields: [
          { name: 'meterNumber', label: 'Meter', validationRegex: '^\\d+$' },
        ],
      });
      expect(result.inputFields[0]?.isRequired).toBe(true);
    });
  });

  describe('updateServiceSchema', () => {
    it('allows changing only one limit (the database CHECK guards the pair)', () => {
      expect(
        updateServiceSchema.safeParse({ minAmount: '20.00' }).success,
      ).toBe(true);
    });

    it('does not allow the code to be changed', () => {
      expect(updateServiceSchema.safeParse({ code: 'changed' }).success).toBe(
        false,
      );
    });

    it('rejects min above max when both are sent', () => {
      expect(
        updateServiceSchema.safeParse({ minAmount: '20', maxAmount: '10' })
          .success,
      ).toBe(false);
    });
  });
});
