import { Money } from '@repo/shared-kernel';
import type { PaymentStatus } from '@repo/contracts';
import type {
  ReconciliationPayment,
  SettlementMatch,
} from './reconciliation-report.js';

export interface SettlementMatchInput {
  readonly reference: string;
  readonly amount: string;
  readonly status: 'PAID' | 'REFUSED';
}

export function matchSettlementItems(
  items: readonly SettlementMatchInput[],
  payments: readonly ReconciliationPayment[],
): SettlementMatch[] {
  const paymentsByReference = new Map(
    payments.map((payment) => [payment.reference, payment]),
  );
  const listedReferences = new Set(items.map((item) => item.reference));
  const results: SettlementMatch[] = items.map((item) => {
    const payment = paymentsByReference.get(item.reference);
    if (!payment) {
      return {
        reference: item.reference,
        paymentId: null,
        classification: 'DIFFERENCE',
        settlementStatus: item.status,
        settlementAmount: item.amount,
        paymentStatus: null,
        paymentAmount: null,
        differences: ['MISSING_IN_PAYLINK'] as const,
        supportFlagged: false,
      };
    }

    const differences: SettlementMatch['differences'][number][] = [];
    if (expectedPaymentStatus(item.status, payment.status) === false) {
      differences.push('STATUS_MISMATCH');
    }
    if (!sameAmount(item.amount, payment.amount)) {
      differences.push('AMOUNT_MISMATCH');
    }
    if (payment.status === 'FAILED') {
      differences.push('FAILED_BUT_LISTED');
    }

    return {
      reference: item.reference,
      paymentId: payment.id,
      classification: differences.length > 0 ? 'DIFFERENCE' : 'MATCHED',
      settlementStatus: item.status,
      settlementAmount: item.amount,
      paymentStatus: payment.status,
      paymentAmount: payment.amount,
      differences,
      supportFlagged: payment.status === 'FAILED',
    };
  });

  for (const payment of payments) {
    if (
      isBillerOutcomeStatus(payment.status) &&
      !listedReferences.has(payment.reference)
    ) {
      results.push({
        reference: payment.reference,
        paymentId: payment.id,
        classification: 'DIFFERENCE',
        settlementStatus: null,
        settlementAmount: null,
        paymentStatus: payment.status,
        paymentAmount: payment.amount,
        differences: ['MISSING_AT_BILLER'],
        supportFlagged: false,
      });
    }
  }

  return results.sort((left, right) =>
    left.reference.localeCompare(right.reference),
  );
}

function expectedPaymentStatus(
  settlementStatus: SettlementMatchInput['status'],
  paymentStatus: PaymentStatus,
): boolean {
  return settlementStatus === 'PAID'
    ? paymentStatus === 'COMPLETED'
    : paymentStatus === 'FAILED' || paymentStatus === 'REFUNDED';
}

function isBillerOutcomeStatus(status: PaymentStatus): boolean {
  return (
    status === 'COMPLETED' ||
    status === 'FAILED' ||
    status === 'REFUNDED' ||
    status === 'UNKNOWN'
  );
}

function sameAmount(left: string, right: string): boolean {
  return new Money(left, 'EGP').equals(new Money(right, 'EGP'));
}
