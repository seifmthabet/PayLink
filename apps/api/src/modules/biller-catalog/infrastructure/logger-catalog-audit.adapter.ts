import { Injectable, Logger } from '@nestjs/common';
import type {
  CatalogAuditEvent,
  CatalogAuditPort,
} from '../application/ports/catalog-audit.port.js';

/**
 * Temporary audit adapter: writes each event to the application log.
 * TODO(P2-11): replace with an adapter that calls the real AuditPort so the
 * audit row is written in the same transaction as the catalog change.
 */
@Injectable()
export class LoggerCatalogAudit implements CatalogAuditPort {
  private readonly logger = new Logger('CatalogAudit');

  record(event: CatalogAuditEvent): Promise<void> {
    this.logger.log(
      JSON.stringify({ ...event, at: new Date().toISOString() }),
    );
    return Promise.resolve();
  }
}
