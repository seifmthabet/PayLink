import { and, eq, gte, inArray, lt } from 'drizzle-orm';
import { Inject, Injectable } from '@nestjs/common';
import { DATABASE_CONNECTION, type Database } from '../../../database/index.js';
import type {
  ReconciliationPaymentPort,
  ReconciliationPaymentView,
} from '../application/payment-query.port.js';
import { payments } from './payment.schema.js';

@Injectable()
export class DrizzleReconciliationPaymentAdapter
  implements ReconciliationPaymentPort
{
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Database) {}

  async listForBillerDate(
    billerId: string,
    businessDate: string,
    timeZone = 'Africa/Cairo',
  ): Promise<ReconciliationPaymentView[]> {
    const [start, end] = businessDateUtcRange(businessDate, timeZone);

    const rows = await this.db
      .select({
        reference: payments.reference,
        amount: payments.amount,
        status: payments.status,
      })
      .from(payments)
      .where(
        and(
          eq(payments.billerId, billerId),
          gte(payments.createdAt, start),
          lt(payments.createdAt, end),
          inArray(payments.status, [
            'COMPLETED',
            'FAILED',
            'REJECTED',
            'REFUNDED',
          ]),
        ),
      );

    return rows as ReconciliationPaymentView[];
  }
}

function businessDateUtcRange(
  businessDate: string,
  timeZone: string,
): readonly [Date, Date] {
  const nextDate = new Date(`${businessDate}T00:00:00.000Z`);
  nextDate.setUTCDate(nextDate.getUTCDate() + 1);
  return [
    localMidnightAsUtc(businessDate, timeZone),
    localMidnightAsUtc(nextDate.toISOString().slice(0, 10), timeZone),
  ];
}

function localMidnightAsUtc(date: string, timeZone: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  const approximateMidnight = Date.UTC(year!, month! - 1, day!);
  let low = approximateMidnight - 36 * 60 * 60 * 1000;
  let high = approximateMidnight + 36 * 60 * 60 * 1000;
  const formatter = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  while (low < high) {
    const midpoint = Math.floor((low + high) / 2);
    if (localDateAt(midpoint, formatter) >= date) {
      high = midpoint;
    } else {
      low = midpoint + 1;
    }
  }

  return new Date(low);
}

function localDateAt(
  timestamp: number,
  formatter: Intl.DateTimeFormat,
): string {
  const parts = Object.fromEntries(
    formatter
      .formatToParts(new Date(timestamp))
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}
