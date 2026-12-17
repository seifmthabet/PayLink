import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gte, lt, sql } from 'drizzle-orm';

import {
  DATABASE_CONNECTION,
  type Database,
  type DatabaseExecutor,
} from '../../../database/index.js';
import type {
  PaymentLimitUsagePort,
  PaymentLimitUsageTransaction,
} from '../application/payment-limit-usage.port.js';
import { payments } from './payment.schema.js';

@Injectable()
export class DrizzlePaymentLimitUsageAdapter
  implements PaymentLimitUsagePort
{
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
  ) {}

  async getCompletedUsage(
    accountId: string,
    periodStart: Date,
    periodEnd: Date,
    transaction?: PaymentLimitUsageTransaction,
  ): Promise<string> {
    const db: DatabaseExecutor =
      (transaction?.transaction as DatabaseExecutor | undefined) ?? this.db;
    const [row] = await db
      .select({
        amount: sql<string>`coalesce(sum(${payments.amount}), 0)::numeric(19, 2)`,
      })
      .from(payments)
      .where(
        and(
          eq(payments.payingAccountId, accountId),
          eq(payments.status, 'COMPLETED'),
          gte(payments.updatedAt, periodStart),
          lt(payments.updatedAt, periodEnd),
        ),
      );

    return row?.amount ?? '0.00';
  }
}
