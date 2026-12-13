import {
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import type { CatalogQueryPort } from '../../biller-catalog/index.js';
import type { PaymentReconciliationReadPort } from '../../payments/index.js';
import {
  SETTLEMENT_BILLER_CODES,
  type SettlementFileStore,
} from './settlement-file.port.js';
import type { DailyReconciliationReport } from './reconciliation-report.port.js';
import { matchSettlementItems } from '../domain/settlement-matcher.js';

export class ReconciliationReportService {
  constructor(
    private readonly files: Pick<SettlementFileStore, 'listReportsForDate'>,
    private readonly payments: PaymentReconciliationReadPort,
    private readonly catalog: Pick<
      CatalogQueryPort,
      'findBillerIdentityByCode'
    >,
    private readonly timeZone: string,
  ) {}

  async execute(businessDate: string): Promise<DailyReconciliationReport> {
    const files = await this.files.listReportsForDate(businessDate);
    const billers = await Promise.all(
      files.map(async (file) => {
        const biller = await this.catalog.findBillerIdentityByCode(
          file.billerCode,
        );
        if (!biller) {
          throw new EntityNotFoundError(
            `Biller "${file.billerCode}" is not configured.`,
            'BILLER_NOT_FOUND',
          );
        }

        const [updatedAtFrom, updatedAtTo] = businessDateUtcRange(
          businessDate,
          this.timeZone,
        );
        const payments = await this.payments.listForReconciliation({
          billerId: biller.id,
          references: [...new Set(file.items.map((item) => item.reference))],
          updatedAtFrom,
          updatedAtTo,
        });

        return {
          billerCode: file.billerCode,
          fileName: file.fileName,
          itemCount: file.items.length,
          matches: matchSettlementItems(file.items, payments),
        };
      }),
    );
    const availableBillers = new Set(files.map((file) => file.billerCode));

    return {
      businessDate,
      missingSettlementFiles: SETTLEMENT_BILLER_CODES.filter(
        (billerCode) => !availableBillers.has(billerCode),
      ),
      billers,
    };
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

  if (localDateAt(low, formatter) !== date) {
    throw new DomainValidationError(
      `Business date "${date}" does not exist in time zone "${timeZone}".`,
      'BUSINESS_DATE_NOT_IN_TIME_ZONE',
    );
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
