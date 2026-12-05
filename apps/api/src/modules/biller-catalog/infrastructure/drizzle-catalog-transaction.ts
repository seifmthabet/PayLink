import type { Database } from '../../../database/database-connection.js';
import type {
  CatalogTransactionContext,
  CatalogTransactionPort,
} from '../application/ports/catalog-transaction.port.js';
import { DrizzleCatalogAudit } from './drizzle-catalog-audit.adapter.js';
import { DrizzleBillerCatalogRepository } from './drizzle-biller-catalog.repository.js';

/**
 * Opens one PostgreSQL transaction and binds the repository and audit adapter to
 * it, so a catalog change and its audit event commit together.
 */
export class DrizzleCatalogTransaction implements CatalogTransactionPort {
  constructor(private readonly db: Database) {}

  run<T>(work: (tx: CatalogTransactionContext) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) =>
      work({
        repository: new DrizzleBillerCatalogRepository(tx),
        audit: new DrizzleCatalogAudit(tx),
      }),
    );
  }
}
