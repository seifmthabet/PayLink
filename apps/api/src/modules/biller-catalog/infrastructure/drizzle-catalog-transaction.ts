import type { AuditTransactionFactory } from '../../../audit/index.js';
import type { Database } from '../../../database/index.js';
import type {
  CatalogTransactionContext,
  CatalogTransactionPort,
} from '../application/ports/catalog-transaction.port.js';
import { DrizzleBillerCatalogRepository } from './drizzle-biller-catalog.repository.js';

/**
 * Opens one PostgreSQL transaction and binds the repository and shared audit
 * adapter to it, so a catalog change and its audit event commit together.
 */
export class DrizzleCatalogTransaction implements CatalogTransactionPort {
  constructor(
    private readonly db: Database,
    private readonly auditFactory: AuditTransactionFactory,
  ) {}

  run<T>(work: (tx: CatalogTransactionContext) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) =>
      work({
        repository: new DrizzleBillerCatalogRepository(tx),
        audit: this.auditFactory.forTransaction(tx),
      }),
    );
  }
}
