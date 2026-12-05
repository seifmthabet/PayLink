/**
 * Plain types for the Biller Catalog use cases.
 * Nothing in this file knows about NestJS, Drizzle or HTTP.
 */

export const BILLER_PROTOCOLS = [
  'REST_JSON',
  'SOAP_XML',
  'ASYNC_JSON',
  'BATCH_CSV',
] as const;
export type BillerProtocol = (typeof BILLER_PROTOCOLS)[number];

export const SERVICE_CATEGORIES = [
  'ELECTRICITY',
  'WATER',
  'MOBILE',
  'INTERNET',
] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

export interface Biller {
  id: string;
  code: string;
  name: string;
  protocol: BillerProtocol;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface InputField {
  id: string;
  serviceId: string;
  name: string;
  label: string;
  validationRegex: string;
  isRequired: boolean;
  isActive: boolean;
}

/** Money is a decimal string such as "5.00", never a JavaScript number. */
export interface BillerServiceItem {
  id: string;
  billerId: string;
  name: string;
  category: ServiceCategory;
  minAmount: string;
  maxAmount: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface BillerServiceWithFields extends BillerServiceItem {
  inputFields: InputField[];
}

// ---- Inputs ----

export interface NewBiller {
  code: string;
  name: string;
  protocol: BillerProtocol;
}

/** The code and protocol are identity: they never change after creation. */
export interface BillerChanges {
  name?: string;
  isActive?: boolean;
}

export interface NewInputField {
  name: string;
  label: string;
  validationRegex: string;
  isRequired: boolean;
}

export interface NewService {
  name: string;
  category: ServiceCategory;
  minAmount: string;
  maxAmount: string;
  inputFields: NewInputField[];
}

export interface ServiceChanges {
  name?: string;
  category?: ServiceCategory;
  minAmount?: string;
  maxAmount?: string;
  isActive?: boolean;
}

/** The field name is what customers submit, so it never changes. */
export interface InputFieldChanges {
  label?: string;
  validationRegex?: string;
  isRequired?: boolean;
  isActive?: boolean;
}
