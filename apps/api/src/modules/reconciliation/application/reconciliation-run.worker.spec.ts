import { describe, expect, it, vi } from 'vitest';
import type { ReconciliationRunRequested } from '@repo/contracts';
import { ReconciliationRunWorker } from './reconciliation-run.worker.js';
import type { DailyReconciliationReport } from './reconciliation-report.port.js';

const request: ReconciliationRunRequested = {
  businessDate: '2026-12-12',
  initiatedBy: 'SCHEDULED',
};

const report: DailyReconciliationReport = {
  businessDate: '2026-12-12',
  missingSettlementFiles: ['NETCO'],
  billers: [
    {
      billerCode: 'AQUACO',
      fileName: 'aqua.csv',
      itemCount: 2,
      matches: [
        {
          reference: 'PL-UNKNOWN',
          paymentId: 'payment-unknown',
          classification: 'DIFFERENCE',
          settlementStatus: null,
          settlementAmount: null,
          paymentStatus: 'UNKNOWN',
          paymentAmount: '100.00',
          differences: ['MISSING_AT_BILLER'],
          supportFlagged: false,
        },
        {
          reference: 'PL-COMPLETED',
          paymentId: 'payment-completed',
          classification: 'DIFFERENCE',
          settlementStatus: null,
          settlementAmount: null,
          paymentStatus: 'COMPLETED',
          paymentAmount: '50.00',
          differences: ['MISSING_AT_BILLER'],
          supportFlagged: false,
        },
      ],
    },
  ],
};

describe('ReconciliationRunWorker', () => {
  it('sends only missing UNKNOWN payments to Payments as RECONCILED_NOT_FOUND', async () => {
    const executeReport = vi.fn().mockResolvedValue(report);
    const applyBillerOutcome = vi.fn().mockResolvedValue({
      paymentId: 'payment-unknown',
      reference: 'PL-UNKNOWN',
      outcomeStatus: 'FAILED',
      disposition: 'APPLIED',
      reason: 'REFUNDED',
    });
    const worker = new ReconciliationRunWorker(
      { execute: executeReport },
      { applyBillerOutcome },
    );

    await expect(worker.execute(request)).resolves.toMatchObject({
      businessDate: '2026-12-12',
      outcomes: [{ disposition: 'APPLIED' }],
    });

    expect(executeReport).toHaveBeenCalledWith('2026-12-12');
    expect(applyBillerOutcome).toHaveBeenCalledTimes(1);
    expect(applyBillerOutcome).toHaveBeenCalledWith({
      paymentId: 'payment-unknown',
      reference: 'PL-UNKNOWN',
      status: 'FAILED',
      source: 'RECONCILIATION',
      reason: 'RECONCILED_NOT_FOUND',
    });
  });

  it('does not silently skip an actionable not-found result without a payment id', async () => {
    const missingPaymentId: DailyReconciliationReport = {
      ...report,
      billers: [
        {
          ...report.billers[0]!,
          matches: [
            {
              ...report.billers[0]!.matches[0]!,
              paymentId: null,
            },
          ],
        },
      ],
    };
    const worker = new ReconciliationRunWorker(
      { execute: vi.fn().mockResolvedValue(missingPaymentId) },
      { applyBillerOutcome: vi.fn() },
    );

    await expect(worker.execute(request)).rejects.toThrow(
      'MISSING_AT_BILLER result has no payment id',
    );
  });
});
