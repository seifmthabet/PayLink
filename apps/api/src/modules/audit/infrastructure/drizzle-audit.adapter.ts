import type { DatabaseExecutor } from '../../../database/index.js';
import type { AuditEvent, AuditPort } from '../application/audit.port.js';
import { auditLog } from './audit.schema.js';

/**
 * Writes rows to `audit.audit_log`. The executor is either the pooled
 * connection or the caller's transaction, so an audit row can never outlive a
 * rolled-back business change.
 */
export class DrizzleAudit implements AuditPort {
  constructor(private readonly db: DatabaseExecutor) {}

  async record(event: AuditEvent): Promise<void> {
    await this.db.insert(auditLog).values({
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId,
      actorId: event.actorId,
      details: event.details,
    });
  }
}
