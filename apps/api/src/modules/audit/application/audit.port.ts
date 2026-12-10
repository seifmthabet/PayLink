import type {
  AuditEvent,
  AuditRecordOptions,
} from '../domain/audit-event.js';

export {
  AUDIT_ACTOR_TYPES,
  type AuditActorType,
  type AuditEvent,
  type AuditRecordOptions,
} from '../domain/audit-event.js';

export const AUDIT_PORT = Symbol('AUDIT_PORT');
export const AUDIT_TRANSACTION_FACTORY = Symbol('AUDIT_TRANSACTION_FACTORY');

/**
 * Outbound port for the append-only audit trail (FR-25).
 *
 * - For database state changes, bind an `AuditPort` to the caller's active
 *   transaction via `AuditTransactionFactory.forTransaction(tx)` so the audit
 *   row commits or rolls back atomically with the business mutation.
 * - For independent security events that do not belong to a successful
 *   database transaction (e.g. failed login attempts), inject `AUDIT_PORT`
 *   directly so events persist independently of any rolled-back transaction.
 */
export interface AuditPort {
  record(event: AuditEvent, options?: AuditRecordOptions): Promise<void>;
}

/**
 * Binds an `AuditPort` to one caller-owned database transaction, so the audit
 * row commits or rolls back with the change it describes. The Audit module
 * never opens or controls the caller's transaction.
 */
export interface AuditTransactionFactory {
  forTransaction(transaction: unknown): AuditPort;
}
