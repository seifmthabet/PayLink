import { DomainValidationError } from '../../../../common/errors/domain.error.js';

const SERVICE_CODE = /^[a-z][a-z0-9_]{1,49}$/;

/**
 * A service code is the stable public identifier of a service under a biller
 * and is immutable after creation.
 */
export class ServiceCode {
  private constructor(readonly value: string) {}

  static create(value: string): ServiceCode {
    const trimmed = value.trim();

    if (!SERVICE_CODE.test(trimmed)) {
      throw new DomainValidationError(
        'Service code must start with a lowercase letter and contain only lowercase letters, digits and _ (2-50 characters)',
        'CATALOG_INVALID_SERVICE_CODE',
        { field: 'code' },
      );
    }

    return new ServiceCode(trimmed);
  }
}
