import type { DatabaseExecutor } from '../../../database/index.js';
import type {
  AuditEvent,
  AuditPort,
  AuditRecordOptions,
} from '../application/audit.port.js';
import { normalizeAndValidateAuditEvent } from '../domain/audit-event.js';
import { auditLog } from './audit.schema.js';

/**
 * Writes rows to `audit.audit_log`. The executor is either the pooled
 * connection (for independent security events) or the caller's transaction (so
 * an audit row can never outlive a rolled-back business change).
 */
export class DrizzleAudit implements AuditPort {
  constructor(private readonly db: DatabaseExecutor) {}

  async record(event: AuditEvent, options?: AuditRecordOptions): Promise<void> {
    const normalized = normalizeAndValidateAuditEvent(event, options);

    await this.db.insert(auditLog).values({
      action: normalized.action,
      entityType: normalized.entityType,
      entityId: normalized.entityId,
      actorId: normalized.actorId,
      actorType: normalized.actorType,
      reason: normalized.reason,
      details: normalized.details,
      correlationId: normalized.correlationId,
    });
  }
}
