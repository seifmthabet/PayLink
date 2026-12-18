/**
 * Application-facing aliases for the biller catalog domain model.
 * The rules live in `domain/`; this file only keeps the vocabulary the use
 * cases and ports share, so nothing here knows about NestJS, Drizzle or HTTP.
 */

export { BILLER_PROTOCOLS } from '../domain/biller-protocol.js';
export type { BillerProtocol } from '../domain/biller-protocol.js';
export { SERVICE_CATEGORIES } from '../domain/service-category.js';
export type { ServiceCategory } from '../domain/service-category.js';
export { AMOUNT_MODES } from '../domain/amount-mode.js';
export type { AmountMode } from '../domain/amount-mode.js';

export type {
  BillerSnapshot as Biller,
  BillerChanges,
  NewBiller,
} from '../domain/biller.js';

export type {
  BillerServiceSnapshot as BillerServiceItem,
  BillerServiceWithFieldsSnapshot as BillerServiceWithFields,
  NewService,
  ServiceChanges,
} from '../domain/biller-service.js';

export type {
  InputFieldSnapshot as InputField,
  InputFieldChanges,
  NewInputField,
} from '../domain/input-field.js';
