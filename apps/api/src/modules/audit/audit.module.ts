import { Module } from '@nestjs/common';
import { DATABASE_CONNECTION, type Database } from '../../database/index.js';
import {
  AUDIT_PORT,
  AUDIT_TRANSACTION_FACTORY,
} from './application/audit.port.js';
import { DrizzleAudit } from './infrastructure/drizzle-audit.adapter.js';
import { DrizzleAuditTransactionFactory } from './infrastructure/drizzle-audit-transaction.factory.js';

/**
 * Shared append-only audit trail (FR-25). Feature modules import
 * `AUDIT_TRANSACTION_FACTORY` and bind it to their own transaction, so an
 * audit row commits or rolls back with the change it describes.
 */
@Module({
  providers: [
    {
      provide: AUDIT_PORT,
      useFactory: (db: Database) => new DrizzleAudit(db),
      inject: [DATABASE_CONNECTION],
    },
    DrizzleAuditTransactionFactory,
    {
      provide: AUDIT_TRANSACTION_FACTORY,
      useExisting: DrizzleAuditTransactionFactory,
    },
  ],
  exports: [AUDIT_PORT, AUDIT_TRANSACTION_FACTORY],
})
export class AuditModule {}
