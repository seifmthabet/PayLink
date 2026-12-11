import type {
  AuditTransactionFactory,
} from '../../audit/index.js';
import type { Database } from '../../../database/index.js';
import { DrizzleFeesAdapter } from './drizzle-fees.adapter.js';
import type {
  FeesTransactionContext,
  FeesTransactionPort,
} from '../application/fees.port.js';

export class DrizzleFeesTransaction implements FeesTransactionPort {
  constructor(
    private readonly db: Database,
    private readonly auditFactory: AuditTransactionFactory,
  ) {}

  run<T>(work: (tx: FeesTransactionContext) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) =>
      work({
        repository: new DrizzleFeesAdapter(tx),
        audit: this.auditFactory.forTransaction(tx),
      }),
    );
  }
}
