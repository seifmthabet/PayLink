import type {
  PaymentOutcomeResult,
  ReconciliationRunRequested,
} from '@repo/contracts';
import type { BillerOutcomeHandler } from '../../payments/index.js';
import { DomainValidationError } from '../../../common/errors/domain.error.js';
import type { ReconciliationReportService } from './reconciliation-report.service.js';
import type { DailyReconciliationReport } from './reconciliation-report.port.js';

export interface ReconciliationRunResult {
  readonly businessDate: string;
  readonly outcomes: readonly PaymentOutcomeResult[];
}

export class ReconciliationRunWorker {
  constructor(
    private readonly reports: Pick<ReconciliationReportService, 'execute'>,
    private readonly outcomes: Pick<BillerOutcomeHandler, 'applyBillerOutcome'>,
  ) {}

  async execute(
    request: ReconciliationRunRequested,
  ): Promise<ReconciliationRunResult> {
    const report: DailyReconciliationReport = await this.reports.execute(
      request.businessDate,
    );
    const outcomes: PaymentOutcomeResult[] = [];

    for (const biller of report.billers) {
      for (const match of biller.matches) {
        if (
          match.paymentStatus !== 'UNKNOWN' ||
          !match.differences.includes('MISSING_AT_BILLER')
        ) {
          continue;
        }

        if (!match.paymentId) {
          throw new DomainValidationError(
            `MISSING_AT_BILLER result has no payment id (${match.reference})`,
            'INVALID_RECONCILIATION_MATCH',
          );
        }

        outcomes.push(
          await this.outcomes.applyBillerOutcome({
            paymentId: match.paymentId,
            reference: match.reference,
            status: 'FAILED',
            reason: 'RECONCILED_NOT_FOUND',
            source: 'RECONCILIATION',
          }),
        );
      }
    }

    return { businessDate: report.businessDate, outcomes };
  }
}
