import type {
  PaginatedDifferences,
  ReconciliationDifferenceRecord,
} from '../application/reconciliation-difference.port.js';
import type {
  ReconciliationDifferenceType,
  ReconciliationReviewStatus,
} from '../domain/reconciliation-report.js';
import type {
  PayLinkStatus,
  SettlementStatus,
} from '../domain/settlement-matcher.js';

export type ApiDifferenceType =
  | 'missing_in_biller'
  | 'missing_in_paylink'
  | 'amount_mismatch'
  | 'status_mismatch';

export interface ReconciliationItemResponse {
  readonly id: string;
  readonly businessDate: string;
  readonly paymentReference: string;
  readonly billerCode: string;
  readonly differenceType: ApiDifferenceType;
  readonly payLinkStatus: PayLinkStatus | null;
  readonly settlementStatus: SettlementStatus | null;
  readonly payLinkAmount: string | null;
  readonly billerAmount: string | null;
  readonly supportFlagged: boolean;
  readonly failedButListed: boolean;
  readonly status: ReconciliationReviewStatus;
  readonly notes: string | null;
  readonly reviewedBy: string | null;
  readonly reviewedAt: string | null;
  readonly createdAt: string;
}

export interface ReconciliationItemPageResponse {
  readonly data: readonly ReconciliationItemResponse[];
  readonly pagination: PaginatedDifferences['pagination'];
}

export function toReconciliationItemResponse(
  record: ReconciliationDifferenceRecord,
): ReconciliationItemResponse {
  return {
    id: record.id,
    businessDate: record.businessDate,
    paymentReference: record.paymentReference,
    billerCode: record.billerCode,
    differenceType: mapDifferenceType(record.differenceType),
    payLinkStatus: record.payLinkStatus,
    settlementStatus: record.settlementStatus,
    payLinkAmount: record.payLinkAmount,
    billerAmount: record.billerAmount,
    supportFlagged: record.supportFlagged,
    failedButListed: record.failedButListed,
    status: record.status,
    notes: record.notes,
    reviewedBy: record.reviewedBy,
    reviewedAt: record.reviewedAt ? record.reviewedAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
  };
}

export function toReconciliationItemPageResponse(
  page: PaginatedDifferences,
): ReconciliationItemPageResponse {
  return {
    data: page.data.map(toReconciliationItemResponse),
    pagination: page.pagination,
  };
}

function mapDifferenceType(
  kind: ReconciliationDifferenceType,
): ApiDifferenceType {
  switch (kind) {
    case 'MISSING_AT_BILLER':
      return 'missing_in_biller';
    case 'MISSING_IN_PAYLINK':
      return 'missing_in_paylink';
    case 'AMOUNT_MISMATCH':
      return 'amount_mismatch';
    case 'STATUS_MISMATCH':
      return 'status_mismatch';
  }
}
