import { Module } from '@nestjs/common';
import { BillerCatalogAdminController } from './api/biller-catalog-admin.controller.js';
import { BillerCatalogController } from './api/biller-catalog.controller.js';
import { BillerCatalogService } from './application/biller-catalog.service.js';
import {
  BILLER_CATALOG_REPOSITORY,
  type BillerCatalogRepositoryPort,
} from './application/ports/biller-catalog.repository.port.js';
import {
  CATALOG_AUDIT_PORT,
  type CatalogAuditPort,
} from './application/ports/catalog-audit.port.js';
import { CATALOG_QUERY_PORT } from './application/ports/catalog-query.port.js';
import { DrizzleBillerCatalogRepository } from './infrastructure/drizzle-biller-catalog.repository.js';
import { DrizzleCatalogQuery } from './infrastructure/drizzle-catalog-query.js';
import { LoggerCatalogAudit } from './infrastructure/logger-catalog-audit.adapter.js';

/**
 * Biller Catalog module.
 * Not @Global: only infrastructure like the database should be. DatabaseModule is global,
 * which is why DATABASE_CONNECTION is available to the repositories without an import here.
 *
 * The use-case service is a plain class, so it is wired with a factory instead of
 * relying on emitted decorator metadata.
 */
@Module({
  controllers: [BillerCatalogAdminController, BillerCatalogController],
  providers: [
    DrizzleBillerCatalogRepository,
    { provide: BILLER_CATALOG_REPOSITORY, useExisting: DrizzleBillerCatalogRepository },
    DrizzleCatalogQuery,
    { provide: CATALOG_QUERY_PORT, useExisting: DrizzleCatalogQuery },
    LoggerCatalogAudit,
    { provide: CATALOG_AUDIT_PORT, useExisting: LoggerCatalogAudit },
    {
      provide: BillerCatalogService,
      useFactory: (
        repository: BillerCatalogRepositoryPort,
        audit: CatalogAuditPort,
      ): BillerCatalogService => new BillerCatalogService(repository, audit),
      inject: [BILLER_CATALOG_REPOSITORY, CATALOG_AUDIT_PORT],
    },
  ],
  exports: [CATALOG_QUERY_PORT],
})
export class BillerCatalogModule {}
