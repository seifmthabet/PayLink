import { EntityNotFoundError } from '../../../common/errors/domain.error.js';
import {
  SubmittedInputFields,
  type InputFieldRule,
} from '../domain/input-validation.js';
import type { CatalogInputValidationPort } from './ports/catalog-input-validation.port.js';
import type {
  BillerInputFieldView,
  CatalogQueryPort,
  PayableServiceView,
} from './ports/catalog-query.port.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validates submitted input fields against the ACTIVE fields of an ACTIVE
 * service. Disabled billers, services and fields do not take part, so
 * disabling something in the admin API takes effect immediately.
 *
 * A plain class: the Nest module wires its dependency.
 */
export class CatalogInputValidator implements CatalogInputValidationPort {
  constructor(private readonly query: CatalogQueryPort) {}

  async validateInputs(
    serviceId: string,
    submitted: unknown,
  ): Promise<PayableServiceView> {
    // A malformed id can never match a row; answer "not found" instead of
    // letting the database reject it with a type error.
    const service = UUID.test(serviceId)
      ? await this.query.findActivePayableService(serviceId)
      : null;

    if (!service) {
      throw new EntityNotFoundError(
        'Service not found',
        'CATALOG_SERVICE_NOT_FOUND',
        { id: serviceId },
      );
    }

    SubmittedInputFields.assertValid(
      service.inputFields.map(toRule),
      submitted,
    );

    return service;
  }

  async validateInputsByCode(
    billerCode: string,
    serviceCode: string,
    submitted: unknown,
  ): Promise<PayableServiceView> {
    const service = await this.query.findActivePayableServiceByCode(
      billerCode,
      serviceCode,
    );

    if (!service) {
      throw new EntityNotFoundError(
        'Service not found',
        'CATALOG_SERVICE_NOT_FOUND',
        { billerCode, serviceCode },
      );
    }

    SubmittedInputFields.assertValid(
      service.inputFields.map(toRule),
      submitted,
    );

    return service;
  }
}

function toRule(field: BillerInputFieldView): InputFieldRule {
  return {
    name: field.name,
    label: field.label,
    validationRegex: field.validation.pattern,
    isRequired: field.required,
    ...(field.validation.minLength === undefined
      ? {}
      : { minLength: field.validation.minLength }),
    ...(field.validation.maxLength === undefined
      ? {}
      : { maxLength: field.validation.maxLength }),
  };
}
