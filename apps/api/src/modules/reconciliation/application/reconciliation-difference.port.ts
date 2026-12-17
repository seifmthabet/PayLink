import type { AuditActorType } from '../../audit/index.js';
import type {
  ReconciliationDifferenceType,
  ReconciliationReviewStatus,
} from '../domain/reconciliation-report.js';
import type {
  PayLinkStatus,
  SettlementStatus,
} from '../domain/settlement-matcher.js';

export const RECONCILIATION_DIFFERENCE_STORE = Symbol(
  'RECONCILIATION_DIFFERENCE_STORE',
);

export interface PersistableDifferenceItem {
  readonly billerCode: string;
  readonly settlementFileId: string | null;
  readonly paymentReference: string;
  readonly differenceType: ReconciliationDifferenceType;
  readonly payLinkStatus: PayLinkStatus | null;
  readonly settlementStatus: SettlementStatus | null;
  readonly payLinkAmount: string | null;
  readonly billerAmount: string | null;
  readonly supportFlagged: boolean;
  readonly failedButListed: boolean;
}

export interface PersistDifferenceReportInput {
  readonly businessDate: string;
  readonly actorId: string | null;
  readonly actorType: AuditActorType;
  readonly items: readonly PersistableDifferenceItem[];
}

export interface ReconciliationDifferenceRecord {
  readonly id: string;
  readonly businessDate: string;
  readonly billerCode: string;
  readonly settlementFileId: string | null;
  readonly paymentReference: string;
  readonly differenceType: ReconciliationDifferenceType;
  readonly payLinkStatus: PayLinkStatus | null;
  readonly settlementStatus: SettlementStatus | null;
  readonly payLinkAmount: string | null;
  readonly billerAmount: string | null;
  readonly supportFlagged: boolean;
  readonly failedButListed: boolean;
  readonly status: ReconciliationReviewStatus;
  readonly notes: string | null;
  readonly reviewedBy: string | null;
  readonly reviewedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ListDifferencesQuery {
  readonly page: number;
  readonly limit: number;
  readonly status?: ReconciliationReviewStatus;
  readonly businessDate?: string;
  readonly billerCode?: string;
  readonly differenceType?: ReconciliationDifferenceType;
}

export interface PaginatedDifferences {
  readonly data: readonly ReconciliationDifferenceRecord[];
  readonly pagination: {
    readonly page: number;
    readonly limit: number;
    readonly totalItems: number;
    readonly totalPages: number;
  };
}

export interface ReviewDifferenceInput {
  readonly id: string;
  readonly status: Exclude<ReconciliationReviewStatus, 'unreviewed'>;
  readonly notes?: string;
  readonly actorId: string;
}

export interface ReconciliationDifferenceStore {
  persistReportDifferences(input: PersistDifferenceReportInput): Promise<void>;
  list(query: ListDifferencesQuery): Promise<PaginatedDifferences>;
  review(
    input: ReviewDifferenceInput,
  ): Promise<ReconciliationDifferenceRecord | null>;
}
