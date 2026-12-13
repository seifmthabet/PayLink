import type { PaymentStatus } from '@repo/contracts';

export interface ReconciliationPayment {
  readonly id: string;
  readonly reference: string;
  readonly amount: string;
  readonly status: PaymentStatus;
  readonly updatedAt: Date;
}

export type ReconciliationDifference =
  | 'STATUS_MISMATCH'
  | 'AMOUNT_MISMATCH'
  | 'MISSING_AT_BILLER'
  | 'MISSING_IN_PAYLINK'
  | 'FAILED_BUT_LISTED';

export interface SettlementMatch {
  readonly reference: string;
  readonly paymentId: string | null;
  readonly classification: 'MATCHED' | 'DIFFERENCE';
  readonly settlementStatus: 'PAID' | 'REFUSED' | null;
  readonly settlementAmount: string | null;
  readonly paymentStatus: PaymentStatus | null;
  readonly paymentAmount: string | null;
  readonly differences: readonly ReconciliationDifference[];
  readonly supportFlagged: boolean;
}
