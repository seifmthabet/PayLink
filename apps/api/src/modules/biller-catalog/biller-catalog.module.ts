import { Module } from '@nestjs/common';
import { DATABASE_CONNECTION, type Database } from '../../database/index.js';
import {
  AUDIT_TRANSACTION_FACTORY,
  AuditModule,
  type AuditTransactionFactory,
} from '../audit/index.js';
import { BillerCatalogAdminController } from './api/biller-catalog-admin.controller.js';
import { BillerCatalogController } from './api/biller-catalog.controller.js';
import { BillerCatalogService } from './application/biller-catalog.service.js';
import { CatalogInputValidator } from './application/catalog-input-validator.service.js';
import { CATALOG_INPUT_VALIDATION_PORT } from './application/ports/catalog-input-validation.port.js';
import {
  CATALOG_QUERY_PORT,
  type CatalogQueryPort,
} from './application/ports/catalog-query.port.js';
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
 * The use-case services are plain classes wired with factories. Every write
 * runs through the transaction port so the audit row commits with it. The two
 * exported ports are the module's public read side: the catalog query and the
 * input-field validation that the payment flow calls.
 */
@Module({
  imports: [AuditModule],
  controllers: [BillerCatalogAdminController, BillerCatalogController],
  providers: [
    DrizzleCatalogQuery,
    { provide: CATALOG_QUERY_PORT, useExisting: DrizzleCatalogQuery },
    {
      provide: CATALOG_INPUT_VALIDATION_PORT,
      useFactory: (query: CatalogQueryPort): CatalogInputValidator =>
        new CatalogInputValidator(query),
      inject: [CATALOG_QUERY_PORT],
    },
    {
      provide: CATALOG_TRANSACTION_PORT,
      useFactory: (
        db: Database,
        auditFactory: AuditTransactionFactory,
      ): CatalogTransactionPort =>
        new DrizzleCatalogTransaction(db, auditFactory),
      inject: [DATABASE_CONNECTION, AUDIT_TRANSACTION_FACTORY],
    },
    {
      provide: BillerCatalogService,
      useFactory: (transaction: CatalogTransactionPort): BillerCatalogService =>
        new BillerCatalogService(transaction),
      inject: [CATALOG_TRANSACTION_PORT],
    },
  ],
  exports: [CATALOG_QUERY_PORT, CATALOG_INPUT_VALIDATION_PORT],
})
export class BillerCatalogModule {}
