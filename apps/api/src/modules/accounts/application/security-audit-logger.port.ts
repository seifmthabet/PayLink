export const SECURITY_AUDIT_LOGGER = Symbol('SECURITY_AUDIT_LOGGER');

export interface SecurityAuditLogger {
  error(message: string, context: Record<string, unknown>): void;
}
