import { Money } from '@repo/shared-kernel';

export type SettlementStatus = 'PAID' | 'REFUSED';
export type PayLinkStatus =
  | 'COMPLETED'
  | 'FAILED'
  | 'REJECTED'
  | 'REFUNDED';

export interface SettlementMatchRow {
  readonly reference: string;
  readonly amount: string;
  readonly status: SettlementStatus;
}

export interface PayLinkMatchRow {
  readonly reference: string;
  readonly amount: string;
  readonly status: PayLinkStatus;
}

export type ReconciliationDifferenceKind =
  | 'MATCHED'
  | 'STATUS_MISMATCH'
  | 'AMOUNT_MISMATCH'
  | 'MISSING_AT_BILLER'
  | 'MISSING_IN_PAYLINK';

export interface ReconciliationDifference {
  readonly reference: string;
  readonly kind: ReconciliationDifferenceKind;
  readonly payLinkStatus?: PayLinkStatus;
  readonly settlementStatus?: SettlementStatus;
  readonly supportFlagged: boolean;
  readonly failedButListed?: boolean;
}

export class SettlementMatcher {
  match(
    settlementRows: readonly SettlementMatchRow[],
    payLinkRows: readonly PayLinkMatchRow[],
  ): ReconciliationDifference[] {
    const settlementByReference = new Map(
      settlementRows.map((row) => [row.reference, row]),
    );
    const payLinkByReference = new Map(
      payLinkRows.map((row) => [row.reference, row]),
    );
    const differences: ReconciliationDifference[] = [];

    for (const reference of [
      ...new Set([...settlementByReference.keys(), ...payLinkByReference.keys()]),
    ].sort()) {
      const settlement = settlementByReference.get(reference);
      const payLink = payLinkByReference.get(reference);

      if (!settlement) {
        differences.push({
          reference,
          kind: 'MISSING_AT_BILLER',
          payLinkStatus: payLink?.status,
          supportFlagged: false,
        });
        continue;
      }

      if (!payLink) {
        differences.push({
          reference,
          kind: 'MISSING_IN_PAYLINK',
          settlementStatus: settlement.status,
          supportFlagged: false,
        });
        continue;
      }

      if (!amountsEqual(settlement.amount, payLink.amount)) {
        differences.push({
          reference,
          kind: 'AMOUNT_MISMATCH',
          payLinkStatus: payLink.status,
          settlementStatus: settlement.status,
          supportFlagged: false,
        });
        continue;
      }

      if (!statusesMatch(settlement.status, payLink.status)) {
        const failedButListed =
          settlement.status === 'PAID' &&
          (payLink.status === 'FAILED' || payLink.status === 'REFUNDED');
        differences.push({
          reference,
          kind: 'STATUS_MISMATCH',
          payLinkStatus: payLink.status,
          settlementStatus: settlement.status,
          supportFlagged: true,
          ...(failedButListed ? { failedButListed: true } : {}),
        });
        continue;
      }

      differences.push({
        reference,
        kind: 'MATCHED',
        payLinkStatus: payLink.status,
        settlementStatus: settlement.status,
        supportFlagged: false,
      });
    }

    return differences;
  }
}

function statusesMatch(
  settlementStatus: SettlementStatus,
  payLinkStatus: PayLinkStatus,
): boolean {
  if (settlementStatus === 'PAID') {
    return payLinkStatus === 'COMPLETED';
  }
  return (
    payLinkStatus === 'FAILED' ||
    payLinkStatus === 'REJECTED' ||
    payLinkStatus === 'REFUNDED'
  );
}

function amountsEqual(left: string, right: string): boolean {
  return new Money(left, 'EGP').equals(new Money(right, 'EGP'));
}
