import type { PayableServiceView } from './catalog-query.port.js';

export const CATALOG_INPUT_VALIDATION_PORT = Symbol(
  'CATALOG_INPUT_VALIDATION_PORT',
);

/**
 * Public port for checking customer-submitted input fields against a service
 * (FR-7). The payment flow calls it before a bill inquiry or a payment.
 * Import it through `biller-catalog/index.js`.
 */
export interface CatalogInputValidationPort {
  /**
   * Resolves with the payable service when every submitted field is valid.
   *
   * Rejects with `EntityNotFoundError` (`CATALOG_SERVICE_NOT_FOUND`) when the
   * service is unknown, disabled, or its biller is disabled, and with
   * `DomainValidationError` (`CATALOG_INVALID_INPUT_FIELDS`) when a field is
   * missing, malformed or unknown. The error `details.violations` lists each
   * problem with a field name, a code and a message.
   */
  validateInputs(
    serviceId: string,
    submitted: unknown,
  ): Promise<PayableServiceView>;

  /**
   * Same validation, resolved by the stable public biller and service codes.
   * Unknown and disabled services are indistinguishable and reject with
   * `EntityNotFoundError` (`CATALOG_SERVICE_NOT_FOUND`).
   */
  validateInputsByCode(
    billerCode: string,
    serviceCode: string,
    submitted: unknown,
  ): Promise<PayableServiceView>;
}
