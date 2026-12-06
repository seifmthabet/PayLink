import type { ServiceCategory } from '../../domain/service-category.js';

export const CATALOG_QUERY_PORT = Symbol('CATALOG_QUERY_PORT');

/** Read model for the public biller list. */
export interface BillerListItem {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

/** Read model for a required customer input. */
export interface BillerInputFieldView {
  name: string;
  label: string;
  type: 'string';
  required: boolean;
  validation: { pattern: string };
}

/** Read model for one service under a biller. */
export interface BillerServiceView {
  id: string;
  name: string;
  minAmount: string;
  maxAmount: string;
  isActive: boolean;
  inputFields: BillerInputFieldView[];
}

/** Read model for the public biller detail endpoint. */
export interface BillerDetailsView extends BillerListItem {
  services: BillerServiceView[];
}

/**
 * What the payment flow needs to start a payment for one service: which biller
 * adapter to call (`billerCode`), the amount interval, and the active fields
 * the customer must fill in. Money stays a decimal string.
 */
export interface PayableServiceView {
  serviceId: string;
  serviceName: string;
  category: ServiceCategory;
  minAmount: string;
  maxAmount: string;
  billerId: string;
  billerCode: string;
  billerName: string;
  inputFields: BillerInputFieldView[];
}

/**
 * Public read side of the catalog (P2-19).
 * Other modules must import this port through `biller-catalog/index.js`, never
 * the Drizzle schema or repository.
 */
export interface CatalogQueryPort {
  listActiveBillers(): Promise<BillerListItem[]>;
  findActiveBillerByCode(code: string): Promise<BillerDetailsView | null>;
  /**
   * A service that can take new payments: the service AND its biller are
   * active. Returns `null` for an unknown, disabled or hidden service.
   */
  findActivePayableService(
    serviceId: string,
  ): Promise<PayableServiceView | null>;
}
