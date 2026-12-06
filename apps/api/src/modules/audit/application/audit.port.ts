export const AUDIT_PORT = Symbol('AUDIT_PORT');
export const AUDIT_TRANSACTION_FACTORY = Symbol('AUDIT_TRANSACTION_FACTORY');

/**
 * One auditable action. `entityId` is text because account ids are text and
 * hold ids are UUID strings; the audit trail must not be constrained by the
 * id type of the module that wrote the row.
 */
export interface AuditEvent {
  /** For example "account.customer.registered". */
  action: string;
  entityType: string;
  entityId: string;
  /** Who did it: the authenticated principal, or null for system actions. */
  actorId: string | null;
  /** What changed. Must not contain secrets such as password hashes. */
  details: Record<string, unknown>;
}

/**
 * Outbound port for the append-only audit trail (FR-25).
 */
export interface AuditPort {
  record(event: AuditEvent): Promise<void>;
}

/**
 * Binds an `AuditPort` to one database transaction, so the audit row commits
 * or rolls back with the change it describes.
 */
export interface AuditTransactionFactory {
  forTransaction(transaction: unknown): AuditPort;
}
