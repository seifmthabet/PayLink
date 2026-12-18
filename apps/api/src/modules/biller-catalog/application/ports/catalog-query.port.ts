import type { AmountMode } from '../../domain/amount-mode.js';
import type { ServiceCategory } from '../../domain/service-category.js';

export const CATALOG_QUERY_PORT = Symbol('CATALOG_QUERY_PORT');

/** Read model for the public biller list. */
export interface BillerListItem {
  id: string;
  code: string;
  name: string;
  description: string;
  isActive: boolean;
}

/**
 * Read model for one biller label, used by historical reads such as the
 * payment lookup. Unlike {@link BillerListItem} it deliberately includes
 * inactive billers: a payment must still show the biller it was made against
 * after that biller is disabled.
 */
export interface BillerIdentityView {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

/** Read model for a required customer input. */
export interface BillerInputFieldView {
  name: string;
  label: string;
  type: 'string' | 'number';
  required: boolean;
  validation: {
    pattern: string;
    minLength?: number;
    maxLength?: number;
  };
}

/** Read model for one service under a biller. */
export interface BillerServiceView {
  id: string;
  code: string;
  name: string;
  amountMode: AmountMode;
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
  serviceCode: string;
  serviceName: string;
  category: ServiceCategory;
  amountMode: AmountMode;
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
   * Historical read: the biller's current identity, including disabled
   * billers. Returns `null` only when the id does not resolve at all.
   */
  findBillerById(id: string): Promise<BillerIdentityView | null>;
  /**
   * Historical read: the biller's current identity by code, including disabled
   * billers. Returns `null` only when the code does not resolve at all.
   */
  findBillerByCode(code: string): Promise<BillerIdentityView | null>;
  /**
   * A service that can take new payments: the service AND its biller are
   * active. Returns `null` for an unknown, disabled or hidden service.
   */
  findActivePayableService(
    serviceId: string,
  ): Promise<PayableServiceView | null>;
  /**
   * A service that can take new payments, resolved by its stable public keys:
   * the biller code and the service code. Returns `null` for an unknown,
   * disabled or hidden service or biller.
   */
  findActivePayableServiceByCode(
    billerCode: string,
    serviceCode: string,
  ): Promise<PayableServiceView | null>;
}
