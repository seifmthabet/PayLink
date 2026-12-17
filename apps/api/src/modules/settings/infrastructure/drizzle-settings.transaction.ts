import { Inject, Injectable } from '@nestjs/common';

import {
  AUDIT_TRANSACTION_FACTORY,
  type AuditTransactionFactory,
} from '../../audit/index.js';
import {
  DATABASE_CONNECTION,
  type Database,
} from '../../../database/index.js';
import type {
  SettingsTransactionContext,
  SettingsTransactionPort,
} from '../application/settings.port.js';
import { DrizzleSettingsRepository } from './drizzle-settings.repository.js';

@Injectable()
export class DrizzleSettingsTransaction implements SettingsTransactionPort {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    @Inject(AUDIT_TRANSACTION_FACTORY)
    private readonly auditFactory: AuditTransactionFactory,
  ) {}

  run<T>(
    work: (context: SettingsTransactionContext) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction((tx) =>
      work({
        settings: new DrizzleSettingsRepository(tx),
        audit: this.auditFactory.forTransaction(tx),
      }),
    );
  }
}
