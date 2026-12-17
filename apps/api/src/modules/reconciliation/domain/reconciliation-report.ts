import {
  SettlementMatcher,
  type PayLinkMatchRow,
  type PayLinkStatus,
  type ReconciliationDifference,
  type ReconciliationDifferenceKind,
  type SettlementMatchRow,
  type SettlementStatus,
} from './settlement-matcher.js';

export type ReconciliationDifferenceType = Exclude<
  ReconciliationDifferenceKind,
  'MATCHED'
>;

export type ReconciliationReviewStatus =
  | 'unreviewed'
  | 'reviewed'
  | 'resolved';

export interface DifferenceReportSummary {
  readonly totalCompared: number;
  readonly matched: number;
  readonly differences: number;
  readonly statusMismatch: number;
  readonly amountMismatch: number;
  readonly missingAtBiller: number;
  readonly missingInPayLink: number;
  readonly supportFlagged: number;
  readonly failedButListed: number;
}

export interface ReportDifferenceEntry {
  readonly reference: string;
  readonly kind: ReconciliationDifferenceType;
  readonly payLinkStatus: PayLinkStatus | null;
  readonly settlementStatus: SettlementStatus | null;
  readonly payLinkAmount: string | null;
  readonly billerAmount: string | null;
  readonly supportFlagged: boolean;
  readonly failedButListed: boolean;
}

export interface BillerDifferenceReport {
  readonly billerCode: string;
  readonly settlementFileId: string | null;
  readonly fileName: string | null;
  readonly settlementItemCount: number;
  readonly payLinkPaymentCount: number;
  readonly summary: DifferenceReportSummary;
  readonly matches: readonly ReconciliationDifference[];
  readonly differences: readonly ReportDifferenceEntry[];
}

export interface DailyDifferenceReport {
  readonly businessDate: string;
  readonly missingSettlementFiles: readonly string[];
  readonly summary: DifferenceReportSummary;
  readonly billers: readonly BillerDifferenceReport[];
}

export function buildBillerDifferenceReport(input: {
  readonly billerCode: string;
  readonly settlementFileId: string | null;
  readonly fileName: string | null;
  readonly settlementRows: readonly SettlementMatchRow[];
  readonly payLinkRows: readonly PayLinkMatchRow[];
  readonly matcher?: SettlementMatcher;
}): BillerDifferenceReport {
  const matcher = input.matcher ?? new SettlementMatcher();
  const matches = matcher.match(input.settlementRows, input.payLinkRows);
  const settlementByRef = new Map(
    input.settlementRows.map((row) => [row.reference, row]),
  );
  const payLinkByRef = new Map(
    input.payLinkRows.map((row) => [row.reference, row]),
  );

  const differences: ReportDifferenceEntry[] = [];
  for (const item of matches) {
    if (item.kind === 'MATCHED') {
      continue;
    }

    const settlement = settlementByRef.get(item.reference);
    const payLink = payLinkByRef.get(item.reference);

    differences.push({
      reference: item.reference,
      kind: item.kind,
      payLinkStatus: item.payLinkStatus ?? null,
      settlementStatus: item.settlementStatus ?? null,
      payLinkAmount: payLink?.amount ?? null,
      billerAmount: settlement?.amount ?? null,
      supportFlagged: item.supportFlagged,
      failedButListed: item.failedButListed === true,
    });
  }

  return {
    billerCode: input.billerCode,
    settlementFileId: input.settlementFileId,
    fileName: input.fileName,
    settlementItemCount: input.settlementRows.length,
    payLinkPaymentCount: input.payLinkRows.length,
    summary: summarizeDifferences(matches),
    matches,
    differences,
  };
}

export function buildDailyDifferenceReport(input: {
  readonly businessDate: string;
  readonly missingSettlementFiles: readonly string[];
  readonly billers: readonly BillerDifferenceReport[];
}): DailyDifferenceReport {
  const totals = input.billers.reduce(
    (acc, biller) => ({
      totalCompared: acc.totalCompared + biller.summary.totalCompared,
      matched: acc.matched + biller.summary.matched,
      differences: acc.differences + biller.summary.differences,
      statusMismatch: acc.statusMismatch + biller.summary.statusMismatch,
      amountMismatch: acc.amountMismatch + biller.summary.amountMismatch,
      missingAtBiller: acc.missingAtBiller + biller.summary.missingAtBiller,
      missingInPayLink: acc.missingInPayLink + biller.summary.missingInPayLink,
      supportFlagged: acc.supportFlagged + biller.summary.supportFlagged,
      failedButListed: acc.failedButListed + biller.summary.failedButListed,
    }),
    emptySummary(),
  );

  return {
    businessDate: input.businessDate,
    missingSettlementFiles: input.missingSettlementFiles,
    summary: totals,
    billers: input.billers,
  };
}

function summarizeDifferences(
  items: readonly ReconciliationDifference[],
): DifferenceReportSummary {
  let matched = 0;
  let differences = 0;
  let statusMismatch = 0;
  let amountMismatch = 0;
  let missingAtBiller = 0;
  let missingInPayLink = 0;
  let supportFlagged = 0;
  let failedButListed = 0;

  for (const item of items) {
    if (item.kind === 'MATCHED') {
      matched += 1;
      continue;
    }

    differences += 1;
    if (item.supportFlagged) supportFlagged += 1;
    if (item.failedButListed) failedButListed += 1;

    switch (item.kind) {
      case 'STATUS_MISMATCH':
        statusMismatch += 1;
        break;
      case 'AMOUNT_MISMATCH':
        amountMismatch += 1;
        break;
      case 'MISSING_AT_BILLER':
        missingAtBiller += 1;
        break;
      case 'MISSING_IN_PAYLINK':
        missingInPayLink += 1;
        break;
    }
  }

  return {
    totalCompared: items.length,
    matched,
    differences,
    statusMismatch,
    amountMismatch,
    missingAtBiller,
    missingInPayLink,
    supportFlagged,
    failedButListed,
  };
}

function emptySummary(): DifferenceReportSummary {
  return {
    totalCompared: 0,
    matched: 0,
    differences: 0,
    statusMismatch: 0,
    amountMismatch: 0,
    missingAtBiller: 0,
    missingInPayLink: 0,
    supportFlagged: 0,
    failedButListed: 0,
  };
}
