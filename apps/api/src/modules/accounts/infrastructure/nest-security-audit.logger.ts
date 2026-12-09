import { Injectable, Logger } from '@nestjs/common';
import type { SecurityAuditLogger } from '../application/security-audit-logger.port.js';

/**
 * Maps the framework-free security audit logger port to Nest's logger so
 * `accounts/application` never imports `@nestjs/common`.
 */
@Injectable()
export class NestSecurityAuditLogger implements SecurityAuditLogger {
  private readonly logger = new Logger('SecurityAudit');

  error(message: string, context: Record<string, unknown>): void {
    this.logger.error(context, message);
  }
}
