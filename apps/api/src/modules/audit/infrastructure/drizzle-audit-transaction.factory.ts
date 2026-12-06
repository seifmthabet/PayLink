import type { DatabaseExecutor } from '../../../database/index.js';
import type {
  AuditPort,
  AuditTransactionFactory,
} from '../application/audit.port.js';
import { DrizzleAudit } from './drizzle-audit.adapter.js';

/**
 * Creates audit adapters bound to the transaction a caller already opened.
 * `transaction` stays opaque so callers never import Drizzle.
 */
export class DrizzleAuditTransactionFactory
  implements AuditTransactionFactory
{
  forTransaction(transaction: unknown): AuditPort {
    return new DrizzleAudit(transaction as DatabaseExecutor);
  }
}
