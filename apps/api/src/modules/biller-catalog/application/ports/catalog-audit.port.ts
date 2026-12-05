export const CATALOG_AUDIT_PORT = Symbol('CATALOG_AUDIT_PORT');

export interface CatalogAuditEvent {
  /** For example "catalog.biller.created". */
  action: string;
  entityType: 'biller' | 'biller_service' | 'input_field';
  entityId: string;
  /** Who did it: the authenticated admin's id. */
  actorId: string | null;
  /** What was sent or changed. */
  details: Record<string, unknown>;
}

/**
 * Outbound port for the audit trail (FR-25).
 * Implementations run inside the catalog unit of work, so the audit row and the
 * catalog change commit or roll back together.
 */
export interface CatalogAuditPort {
  record(event: CatalogAuditEvent): Promise<void>;
}
