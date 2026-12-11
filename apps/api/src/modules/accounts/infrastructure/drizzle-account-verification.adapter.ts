import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import {
  DATABASE_CONNECTION,
  type Database,
} from '../../../database/index.js';
import type {
  AccountVerificationPort,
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
  ): Promise<AccountVerificationView | null> {
    const [row] = await this.db
      .select({ verificationLevel: accounts.verificationLevel })
      .from(accounts)
      .where(eq(accounts.id, accountId))
      .limit(1);

    return row
      ? {
          accountId,
          verificationLevel: row.verificationLevel as VerificationLevel,
        }
      : null;
  }
}
