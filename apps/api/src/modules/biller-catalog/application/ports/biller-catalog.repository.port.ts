import type {
  Biller,
  BillerChanges,
  BillerServiceItem,
  BillerServiceWithFields,
  InputField,
  InputFieldChanges,
  NewBiller,
  NewInputField,
  NewService,
  ServiceChanges,
} from '../catalog.types.js';

/** Injection token: the interface below has no runtime value, so Nest needs a token. */
export const BILLER_CATALOG_REPOSITORY = Symbol('BILLER_CATALOG_REPOSITORY');

/**
 * Outbound port: everything the use cases need from storage.
 * Methods that look up a parent or target row return `null` when it does not exist.
 */
export interface BillerCatalogRepositoryPort {
  insertBiller(input: NewBiller): Promise<Biller>;
  updateBiller(id: string, changes: BillerChanges): Promise<Biller | null>;

  /** Used to validate a partial amount change against the stored interval. */
  findServiceById(id: string): Promise<BillerServiceItem | null>;

  /** Creates the service and its input fields in one transaction. */
  insertService(
    billerId: string,
    input: NewService,
  ): Promise<BillerServiceWithFields | null>;
  updateService(
    id: string,
    changes: ServiceChanges,
  ): Promise<BillerServiceItem | null>;

  insertInputField(
    serviceId: string,
    input: NewInputField,
  ): Promise<InputField | null>;
  updateInputField(
    id: string,
    changes: InputFieldChanges,
  ): Promise<InputField | null>;
}
