import { Module } from '@nestjs/common';
import {
  DATABASE_CONNECTION,
  type Database,
} from '../../database/database-connection.js';
import { BillerCatalogAdminController } from './api/biller-catalog-admin.controller.js';
import { BillerCatalogController } from './api/biller-catalog.controller.js';
import { BillerCatalogService } from './application/biller-catalog.service.js';
import { CATALOG_QUERY_PORT } from './application/ports/catalog-query.port.js';
import {
  CATALOG_TRANSACTION_PORT,
  type CatalogTransactionPort,
} from './application/ports/catalog-transaction.port.js';
import { DrizzleCatalogQuery } from './infrastructure/drizzle-catalog-query.js';
import { DrizzleCatalogTransaction } from './infrastructure/drizzle-catalog-transaction.js';

/**
 * Biller Catalog module.
 * Not @Global: only infrastructure like the database should be. DatabaseModule is global,
 * which is why DATABASE_CONNECTION is available here without an import.
 *
 * The use-case service is a plain class wired with a factory, and every write
 * runs through the transaction port so the audit row commits with it.
 */
@Module({
  controllers: [BillerCatalogAdminController, BillerCatalogController],
  providers: [
    DrizzleCatalogQuery,
    { provide: CATALOG_QUERY_PORT, useExisting: DrizzleCatalogQuery },
    {
      provide: CATALOG_TRANSACTION_PORT,
      useFactory: (db: Database): CatalogTransactionPort =>
        new DrizzleCatalogTransaction(db),
      inject: [DATABASE_CONNECTION],
    },
    {
      provide: BillerCatalogService,
      useFactory: (transaction: CatalogTransactionPort): BillerCatalogService =>
        new BillerCatalogService(transaction),
      inject: [CATALOG_TRANSACTION_PORT],
    },
  ],
  exports: [CATALOG_QUERY_PORT],
})
export class BillerCatalogModule {}
