import { Module } from '@nestjs/common';
import { BillerCatalogAdminController } from './api/biller-catalog-admin.controller.js';
import { BillerCatalogService } from './application/biller-catalog.service.js';
import { BILLER_CATALOG_REPOSITORY } from './application/ports/biller-catalog.repository.port.js';
import { CATALOG_AUDIT_PORT } from './application/ports/catalog-audit.port.js';
import { DrizzleBillerCatalogRepository } from './infrastructure/drizzle-biller-catalog.repository.js';
import { LoggerCatalogAudit } from './infrastructure/logger-catalog-audit.adapter.js';

/**
 * Biller Catalog module.
 * Not @Global: only infrastructure like the database should be. DatabaseModule is global,
 * which is why DATABASE_CONNECTION is available to the repository without an import here.
 *
 * `exports` is empty on purpose. P2-19 will export the public CatalogQueryPort.
 */
@Module({
  controllers: [BillerCatalogAdminController],
  providers: [
    BillerCatalogService,
    // "When someone asks for this token, build this class": the port-to-adapter wiring.
    { provide: BILLER_CATALOG_REPOSITORY, useClass: DrizzleBillerCatalogRepository },
    { provide: CATALOG_AUDIT_PORT, useClass: LoggerCatalogAudit },
  ],
})
export class BillerCatalogModule {}
