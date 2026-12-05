export const CATALOG_AUDIT_PORT = Symbol('CATALOG_AUDIT_PORT');

export interface CatalogAuditEvent {
  /** For example "catalog.biller.created". */
  action: string;
  entityType: 'biller' | 'biller_service' | 'input_field';
  entityId: string;
  /** Who did it. `null` until authentication (P2-05) exists. */
  actorId: string | null;
  /** What was sent or changed. */
  details: Record<string, unknown>;
}

/**
 * Outbound port for the audit trail (FR-25).
 * TODO(P2-11): replace the logger adapter with one that writes through the real
 * AuditPort, inside the same database transaction as the change.
 */
export interface CatalogAuditPort {
  record(event: CatalogAuditEvent): Promise<void>;
}
