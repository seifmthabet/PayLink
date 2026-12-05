import type { DatabaseExecutor } from '../../../database/database-connection.js';
import type {
  CatalogAuditEvent,
  CatalogAuditPort,
} from '../application/ports/catalog-audit.port.js';
import { auditEvents } from './biller-catalog.schema.js';

/**
 * Writes audit events to `catalog.audit_events`. It shares the catalog
 * transaction, so a failed audit rolls the mutation back.
 */
export class DrizzleCatalogAudit implements CatalogAuditPort {
  constructor(private readonly db: DatabaseExecutor) {}

  async record(event: CatalogAuditEvent): Promise<void> {
    await this.db.insert(auditEvents).values({
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId,
      actorId: event.actorId,
      details: event.details,
    });
  }
}
