import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { DatabaseExecutor } from '../../../database/index.js';
import type {
  AuditEvent,
  AuditPort,
  AuditRecordOptions,
} from '../application/audit.port.js';
import { normalizeAndValidateAuditEvent } from '../domain/audit-event.js';
import { auditLog } from './audit.schema.js';

let lastAuditTimestampMs = 0;
let lastAuditSequence = 0;

/**
 * Generates a monotonically increasing RFC 9562 UUIDv7 so audit rows written
 * inside the same transaction or millisecond sort deterministically by `(created_at, id)`.
 */
function nextMonotonicUuidV7(): string {
  const nowMs = Date.now();
  if (nowMs > lastAuditTimestampMs) {
    lastAuditTimestampMs = nowMs;
    lastAuditSequence = 0;
  } else {
    lastAuditSequence += 1;
    if (lastAuditSequence > 0x0fff) {
      lastAuditTimestampMs += 1;
      lastAuditSequence = 0;
    }
  }

  const bytes = randomBytes(16);
  let ts = lastAuditTimestampMs;
  for (let i = 5; i >= 0; i -= 1) {
    bytes[i] = ts % 256;
    ts = Math.floor(ts / 256);
  }
  bytes[6] = 0x70 | ((lastAuditSequence >>> 8) & 0x0f);
  bytes[7] = lastAuditSequence & 0xff;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;

  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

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
      id: nextMonotonicUuidV7(),
      action: normalized.action,
      entityType: normalized.entityType,
      entityId: normalized.entityId,
      actorId: normalized.actorId,
      actorType: normalized.actorType,
      reason: normalized.reason,
      details: normalized.details,
      correlationId: normalized.correlationId,
      // Use wall-clock statement time rather than transaction_timestamp() (`now()`)
      // so consecutive audit entries inside one transaction preserve their order.
      createdAt: sql`clock_timestamp()`,
    });
  }
}
