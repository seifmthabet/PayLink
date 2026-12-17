import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import {
  DATABASE_CONNECTION,
  type Database,
  type DatabaseExecutor,
} from '../../../database/index.js';
import type {
  AccountVerificationPort,
  AccountVerificationTransaction,
  AccountVerificationView,
} from '../application/account-verification.port.js';
import type { VerificationLevel } from '../domain/verification-level.js';
import { accounts } from './accounts.schema.js';

@Injectable()
export class DrizzleAccountVerificationAdapter
  implements AccountVerificationPort
{
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
  ) {}

  async getVerificationLevel(
    accountId: string,
    transaction?: AccountVerificationTransaction,
  ): Promise<AccountVerificationView | null> {
    const db: DatabaseExecutor =
      (transaction?.transaction as DatabaseExecutor | undefined) ?? this.db;
    const query = db
      .select({
        verificationLevel: accounts.verificationLevel,
        status: accounts.status,
      })
      .from(accounts)
      .where(eq(accounts.id, accountId))
      .limit(1);
    const [row] = transaction ? await query.for('update') : await query;

    return row
      ? {
          accountId,
          verificationLevel: row.verificationLevel as VerificationLevel,
          status: row.status as AccountVerificationView['status'],
        }
      : null;
  }
}
