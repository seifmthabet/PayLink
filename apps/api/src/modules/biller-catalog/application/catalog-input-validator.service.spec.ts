import { vi } from 'vitest';
import {
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import { CatalogInputValidator } from './catalog-input-validator.service.js';
import type {
  CatalogQueryPort,
  PayableServiceView,
} from './ports/catalog-query.port.js';

const SERVICE_ID = '3f2b9c1e-5a4d-4e6f-8b7a-1c2d3e4f5a6b';

const service: PayableServiceView = {
  serviceId: SERVICE_ID,
  serviceCode: 'electricity',
  serviceName: 'Electricity bill',
  category: 'ELECTRICITY',
  amountMode: 'fixed',
  minAmount: '5.00',
  maxAmount: '10000.00',
  billerId: 'biller-1',
  billerCode: 'ELECTROCO',
  billerName: 'ElectroCo',
  inputFields: [
    {
      name: 'meterNumber',
      label: 'Meter number',
      type: 'string',
      required: true,
      validation: { pattern: '^\\d{8,12}$' },
    },
    {
      name: 'phone',
      label: 'Phone',
      type: 'string',
      required: false,
      validation: { pattern: '^\\+[1-9]\\d{7,14}$' },
    },
  ],
};

describe('CatalogInputValidator', () => {
  const findActivePayableService = vi.fn();
  const findActivePayableServiceByCode = vi.fn();
  let validator: CatalogInputValidator;

  beforeEach(() => {
    vi.resetAllMocks();
    validator = new CatalogInputValidator({
      findActivePayableService,
      findActivePayableServiceByCode,
    } as unknown as CatalogQueryPort);
  });

  it('returns the payable service when the inputs are valid', async () => {
    findActivePayableService.mockResolvedValue(service);

    const result = await validator.validateInputs(SERVICE_ID, {
      meterNumber: '12345678',
    });

    expect(result).toBe(service);
    expect(findActivePayableService).toHaveBeenCalledWith(SERVICE_ID);
  });

  it('uses the pattern, the label and the required flag stored in the catalog', async () => {
    findActivePayableService.mockResolvedValue(service);

    await expect(
      validator.validateInputs(SERVICE_ID, { phone: 'nope' }),
    ).rejects.toMatchObject({
      code: 'CATALOG_INVALID_INPUT_FIELDS',
      details: {
        violations: [
          {
            field: 'meterNumber',
            code: 'REQUIRED',
            message: 'Meter number is required',
          },
          {
            field: 'phone',
            code: 'INVALID_FORMAT',
            message: 'Phone has an invalid format',
          },
        ],
      },
    });
  });

  it('rejects invalid input with a DomainValidationError', async () => {
    findActivePayableService.mockResolvedValue(service);

    await expect(
      validator.validateInputs(SERVICE_ID, { meterNumber: '12' }),
    ).rejects.toBeInstanceOf(DomainValidationError);
  });

  it('answers not found when the service is unknown, disabled or its biller is disabled', async () => {
    findActivePayableService.mockResolvedValue(null);

    const error = await validator
      .validateInputs(SERVICE_ID, { meterNumber: '12345678' })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(EntityNotFoundError);
    expect(error).toMatchObject({ code: 'CATALOG_SERVICE_NOT_FOUND' });
  });

  it('answers not found for a malformed id without querying the database', async () => {
    await expect(
      validator.validateInputs('not-a-uuid', {}),
    ).rejects.toBeInstanceOf(EntityNotFoundError);
    expect(findActivePayableService).not.toHaveBeenCalled();
  });

  it('checks the service before the inputs, so a hidden service never leaks its fields', async () => {
    findActivePayableService.mockResolvedValue(null);

    await expect(
      validator.validateInputs(SERVICE_ID, {}),
    ).rejects.toBeInstanceOf(EntityNotFoundError);
  });

  describe('validateInputsByCode', () => {
    it('resolves the service by biller and service code and validates inputs', async () => {
      findActivePayableServiceByCode.mockResolvedValue(service);

      const result = await validator.validateInputsByCode(
        'ELECTROCO',
        'electricity',
        { meterNumber: '12345678' },
      );

      expect(result).toBe(service);
      expect(findActivePayableServiceByCode).toHaveBeenCalledWith(
        'ELECTROCO',
        'electricity',
      );
    });

    it('answers not found when the biller or service code is unknown or hidden', async () => {
      findActivePayableServiceByCode.mockResolvedValue(null);

      const error = await validator
        .validateInputsByCode('ELECTROCO', 'missing', {})
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(EntityNotFoundError);
      expect(error).toMatchObject({
        code: 'CATALOG_SERVICE_NOT_FOUND',
        details: { billerCode: 'ELECTROCO', serviceCode: 'missing' },
      });
    });
  });
});
