import { describe, expect, it } from 'vitest';
import {
  buildBillerDifferenceReport,
  buildDailyDifferenceReport,
} from './reconciliation-report.js';

describe('reconciliation-report domain builder', () => {
  it('builds per-biller and daily summaries across all difference classifications', () => {
    const billerReport = buildBillerDifferenceReport({
      billerCode: 'BILLER_A',
      settlementFileId: 'file-1',
      fileName: 'biller-a-2026-12-16.csv',
      settlementRows: [
        { reference: 'PL-1', amount: '100.00', status: 'PAID' },
        { reference: 'PL-2', amount: '200.00', status: 'PAID' },
        { reference: 'PL-3', amount: '150.00', status: 'PAID' },
        { reference: 'PL-5', amount: '75.00', status: 'PAID' },
      ],
      payLinkRows: [
        { reference: 'PL-1', amount: '100.00', status: 'COMPLETED' },
        { reference: 'PL-2', amount: '200.00', status: 'FAILED' },
        { reference: 'PL-3', amount: '140.00', status: 'COMPLETED' },
        { reference: 'PL-4', amount: '50.00', status: 'COMPLETED' },
      ],
    });

    expect(billerReport.summary).toEqual({
      totalCompared: 5,
      matched: 1,
      differences: 4,
      statusMismatch: 1,
      amountMismatch: 1,
      missingAtBiller: 1,
      missingInPayLink: 1,
      supportFlagged: 1,
      failedButListed: 1,
    });

    expect(billerReport.differences).toEqual([
      {
        reference: 'PL-2',
        kind: 'STATUS_MISMATCH',
        payLinkStatus: 'FAILED',
        settlementStatus: 'PAID',
        payLinkAmount: '200.00',
        billerAmount: '200.00',
        supportFlagged: true,
        failedButListed: true,
      },
      {
        reference: 'PL-3',
        kind: 'AMOUNT_MISMATCH',
        payLinkStatus: 'COMPLETED',
        settlementStatus: 'PAID',
        payLinkAmount: '140.00',
        billerAmount: '150.00',
        supportFlagged: false,
        failedButListed: false,
      },
      {
        reference: 'PL-4',
        kind: 'MISSING_AT_BILLER',
        payLinkStatus: 'COMPLETED',
        settlementStatus: null,
        payLinkAmount: '50.00',
        billerAmount: null,
        supportFlagged: false,
        failedButListed: false,
      },
      {
        reference: 'PL-5',
        kind: 'MISSING_IN_PAYLINK',
        payLinkStatus: null,
        settlementStatus: 'PAID',
        payLinkAmount: null,
        billerAmount: '75.00',
        supportFlagged: false,
        failedButListed: false,
      },
    ]);

    const daily = buildDailyDifferenceReport({
      businessDate: '2026-12-16',
      missingSettlementFiles: ['BILLER_B'],
      billers: [billerReport],
    });

    expect(daily.missingSettlementFiles).toEqual(['BILLER_B']);
    expect(daily.summary).toEqual(billerReport.summary);
  });
});
