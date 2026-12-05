import type { BillerCatalogRepositoryPort } from './biller-catalog.repository.port.js';
import type { CatalogAuditPort } from './catalog-audit.port.js';

export const CATALOG_TRANSACTION_PORT = Symbol('CATALOG_TRANSACTION_PORT');

/** Adapters bound to one database transaction. */
export interface CatalogTransactionContext {
  repository: BillerCatalogRepositoryPort;
  audit: CatalogAuditPort;
}

/**
 * Runs a catalog use case in one database transaction: the write and its audit
 * event either both commit or both roll back.
 */
export interface CatalogTransactionPort {
  run<T>(work: (tx: CatalogTransactionContext) => Promise<T>): Promise<T>;
}
