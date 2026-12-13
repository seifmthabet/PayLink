import { describe, expect, it } from 'vitest';
import { matchSettlementItems } from './settlement-matcher.js';
import type { ReconciliationPayment } from './reconciliation-report.js';

const settledAt = new Date('2026-12-12T10:00:00.000Z');

function item(
  reference: string,
  amount: string,
  status: 'PAID' | 'REFUSED' = 'PAID',
): { reference: string; amount: string; status: 'PAID' | 'REFUSED' } {
  return {
    reference,
    amount,
    status,
  };
}

function payment(
  reference: string,
  amount: string,
  status: ReconciliationPayment['status'] = 'COMPLETED',
): ReconciliationPayment {
  return {
    id: `id-${reference}`,
    reference,
    amount,
    status,
    updatedAt: settledAt,
  };
}

describe('matchSettlementItems', () => {
  it('reports matches, discrepancies, missing records, and failed-but-listed without fixing them', () => {
    const results = matchSettlementItems(
      [
        item('matched', '100.00'),
        item('status-mismatch', '100.00'),
        item('amount-mismatch', '100.00'),
        item('missing-in-paylink', '100.00'),
        item('failed-listed', '25.00'),
      ],
      [
        payment('matched', '100.00'),
        payment('status-mismatch', '100.00', 'REFUNDED'),
        payment('amount-mismatch', '101.00'),
        payment('failed-listed', '25.00', 'FAILED'),
        payment('missing-at-biller', '8.00'),
      ],
    );

    expect(results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          reference: 'matched',
          classification: 'MATCHED',
          differences: [],
          supportFlagged: false,
        }),
        expect.objectContaining({
          reference: 'status-mismatch',
          classification: 'DIFFERENCE',
          differences: ['STATUS_MISMATCH'],
        }),
        expect.objectContaining({
          reference: 'amount-mismatch',
          classification: 'DIFFERENCE',
          differences: ['AMOUNT_MISMATCH'],
        }),
        expect.objectContaining({
          reference: 'missing-in-paylink',
          classification: 'DIFFERENCE',
          differences: ['MISSING_IN_PAYLINK'],
        }),
        expect.objectContaining({
          reference: 'missing-at-biller',
          classification: 'DIFFERENCE',
          differences: ['MISSING_AT_BILLER'],
        }),
        expect.objectContaining({
          reference: 'failed-listed',
          classification: 'DIFFERENCE',
          differences: ['STATUS_MISMATCH', 'FAILED_BUT_LISTED'],
          supportFlagged: true,
        }),
      ]),
    );
    expect(results).toHaveLength(6);
  });

  it('reports both amount and status mismatches for the same payment', () => {
    const [result] = matchSettlementItems(
      [item('PL-1', '50.00')],
      [payment('PL-1', '51.00', 'REFUNDED')],
    );

    expect(result?.differences).toEqual(['STATUS_MISMATCH', 'AMOUNT_MISMATCH']);
  });

  it('classifies UNKNOWN payments absent from the biller file as missing at the biller', () => {
    const [result] = matchSettlementItems(
      [],
      [payment('pending', '12.00', 'UNKNOWN')],
    );

    expect(result).toMatchObject({
      reference: 'pending',
      paymentId: 'id-pending',
      paymentStatus: 'UNKNOWN',
      classification: 'DIFFERENCE',
      differences: ['MISSING_AT_BILLER'],
    });
  });
});
