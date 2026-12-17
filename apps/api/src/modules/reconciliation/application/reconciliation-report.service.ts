import { EntityNotFoundError } from '../../../common/errors/domain.error.js';
import type { AuditActorType } from '../../audit/index.js';
import type { CatalogQueryPort } from '../../biller-catalog/index.js';
import type { ReconciliationPaymentPort } from '../../payments/index.js';
import {
  buildBillerDifferenceReport,
  buildDailyDifferenceReport,
  type BillerDifferenceReport,
  type DailyDifferenceReport,
} from '../domain/reconciliation-report.js';
import type {
  ListDifferencesQuery,
  PaginatedDifferences,
  PersistableDifferenceItem,
  ReconciliationDifferenceRecord,
  ReconciliationDifferenceStore,
  ReviewDifferenceInput,
} from './reconciliation-difference.port.js';
import type { SettlementFileStore } from './settlement-file.port.js';

export interface ReconcileDateActor {
  readonly actorId: string | null;
  readonly actorType: AuditActorType;
}

/**
 * Compares ingested settlement files against PayLink payments for a business
 * date and produces a difference report without mutating payments or ledger
 * entries (FR-26, Hard Case 7).
 */
export class ReconciliationReportService {
  constructor(
    private readonly files: Pick<SettlementFileStore, 'listFilesForDate'>,
    private readonly payments: ReconciliationPaymentPort,
    private readonly catalog: Pick<CatalogQueryPort, 'findBillerByCode'>,
    private readonly differences: ReconciliationDifferenceStore,
    private readonly registeredBillerCodes: readonly string[],
    private readonly timeZone: string,
  ) {}

  /**
   * Read-only report computation for a business date. Never mutates payments,
   * ledger entries, or persisted difference records.
   */
  async generateReport(businessDate: string): Promise<DailyDifferenceReport> {
    const files = await this.files.listFilesForDate(businessDate);
    const availableCodes = new Set(files.map((file) => file.billerCode));

    const billers: BillerDifferenceReport[] = await Promise.all(
      files.map(async (file) => {
        const biller = await this.catalog.findBillerByCode(file.billerCode);
        if (!biller) {
          throw new EntityNotFoundError(
            `Biller "${file.billerCode}" is not configured.`,
            'BILLER_NOT_FOUND',
          );
        }

        const payLinkRows = await this.payments.listForBillerDate(
          biller.id,
          businessDate,
          this.timeZone,
        );

        return buildBillerDifferenceReport({
          billerCode: file.billerCode,
          settlementFileId: file.id,
          fileName: file.fileName,
          settlementRows: file.items.map((item) => ({
            reference: item.reference,
            amount: item.amount,
            status: item.status,
          })),
          payLinkRows,
        });
      }),
    );

    const missingSettlementFiles = this.registeredBillerCodes.filter(
      (code) => !availableCodes.has(code),
    );

    return buildDailyDifferenceReport({
      businessDate,
      missingSettlementFiles,
      billers,
    });
  }

  /**
   * Generates the difference report for a business date and idempotently
   * persists non-matched differences for support review. Never touches
   * payment rows or wallet ledger entries.
   */
  async reconcileDate(
    businessDate: string,
    actor: ReconcileDateActor = {
      actorId: 'system:reconciliation-matcher',
      actorType: 'SYSTEM',
    },
  ): Promise<DailyDifferenceReport> {
    const report = await this.generateReport(businessDate);
    const items: PersistableDifferenceItem[] = report.billers.flatMap(
      (biller) =>
        biller.differences.map((difference) => ({
          billerCode: biller.billerCode,
          settlementFileId: biller.settlementFileId,
          paymentReference: difference.reference,
          differenceType: difference.kind,
          payLinkStatus: difference.payLinkStatus,
          settlementStatus: difference.settlementStatus,
          payLinkAmount: difference.payLinkAmount,
          billerAmount: difference.billerAmount,
          supportFlagged: difference.supportFlagged,
          failedButListed: difference.failedButListed,
        })),
    );

    await this.differences.persistReportDifferences({
      businessDate,
      actorId: actor.actorId,
      actorType: actor.actorType,
      items,
    });

    return report;
  }

  listDifferences(query: ListDifferencesQuery): Promise<PaginatedDifferences> {
    return this.differences.list(query);
  }

  async reviewDifference(
    input: ReviewDifferenceInput,
  ): Promise<ReconciliationDifferenceRecord> {
    const updated = await this.differences.review(input);
    if (!updated) {
      throw new EntityNotFoundError(
        'Reconciliation difference item not found.',
        'RECONCILIATION_ITEM_NOT_FOUND',
        { id: input.id },
      );
    }
    return updated;
  }
}
