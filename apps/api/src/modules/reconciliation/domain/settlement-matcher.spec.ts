import { describe, expect, it } from 'vitest';
import { SettlementMatcher } from './settlement-matcher.js';

describe('SettlementMatcher', () => {
  const matcher = new SettlementMatcher();

  it('reports matched settlement and PayLink rows', () => {
    expect(
      matcher.match(
        [
          {
            reference: 'PL-1',
            amount: '350.00',
            status: 'PAID',
          },
        ],
        [
          {
            reference: 'PL-1',
            amount: '350.00',
            status: 'COMPLETED',
          },
        ],
      ),
    ).toEqual([
      {
        reference: 'PL-1',
        kind: 'MATCHED',
        payLinkStatus: 'COMPLETED',
        settlementStatus: 'PAID',
        supportFlagged: false,
      },
    ]);
  });

  it('reports a status mismatch', () => {
    expect(
      matcher.match(
        [{ reference: 'PL-2', amount: '350.00', status: 'PAID' }],
        [{ reference: 'PL-2', amount: '350.00', status: 'FAILED' }],
      )[0],
    ).toMatchObject({
      reference: 'PL-2',
      kind: 'STATUS_MISMATCH',
      supportFlagged: true,
    });
  });

  it('flags a FAILED PayLink payment also listed as PAID', () => {
    expect(
      matcher.match(
        [{ reference: 'PL-3', amount: '350.00', status: 'PAID' }],
        [{ reference: 'PL-3', amount: '350.00', status: 'FAILED' }],
      )[0],
    ).toMatchObject({
      kind: 'STATUS_MISMATCH',
      supportFlagged: true,
      failedButListed: true,
    });
  });

  it('reports an amount mismatch', () => {
    expect(
      matcher.match(
        [{ reference: 'PL-4', amount: '400.00', status: 'PAID' }],
        [{ reference: 'PL-4', amount: '350.00', status: 'COMPLETED' }],
      )[0],
    ).toMatchObject({
      kind: 'AMOUNT_MISMATCH',
      supportFlagged: false,
    });
  });

  it('reports a payment missing at the biller', () => {
    expect(
      matcher.match(
        [],
        [{ reference: 'PL-5', amount: '350.00', status: 'COMPLETED' }],
      )[0],
    ).toMatchObject({
      reference: 'PL-5',
      kind: 'MISSING_AT_BILLER',
      supportFlagged: false,
    });
  });

  it('reports a settlement row missing in PayLink', () => {
    expect(
      matcher.match(
        [{ reference: 'PL-6', amount: '350.00', status: 'PAID' }],
        [],
      )[0],
    ).toMatchObject({
      reference: 'PL-6',
      kind: 'MISSING_IN_PAYLINK',
      supportFlagged: false,
    });
  });

  it('flags a REFUNDED PayLink payment listed as PAID (Hard Case 7)', () => {
    expect(
      matcher.match(
        [{ reference: 'PL-7', amount: '350.00', status: 'PAID' }],
        [{ reference: 'PL-7', amount: '350.00', status: 'REFUNDED' }],
      )[0],
    ).toMatchObject({
      reference: 'PL-7',
      kind: 'STATUS_MISMATCH',
      payLinkStatus: 'REFUNDED',
      settlementStatus: 'PAID',
      supportFlagged: true,
      failedButListed: true,
    });
  });

  it('treats REFUSED settlement rows as matching FAILED, REJECTED, and REFUNDED payments', () => {
    expect(
      matcher.match(
        [
          { reference: 'PL-8A', amount: '100.00', status: 'REFUSED' },
          { reference: 'PL-8B', amount: '100.00', status: 'REFUSED' },
          { reference: 'PL-8C', amount: '100.00', status: 'REFUSED' },
        ],
        [
          { reference: 'PL-8A', amount: '100.00', status: 'FAILED' },
          { reference: 'PL-8B', amount: '100.00', status: 'REJECTED' },
          { reference: 'PL-8C', amount: '100.00', status: 'REFUNDED' },
        ],
      ),
    ).toEqual([
      {
        reference: 'PL-8A',
        kind: 'MATCHED',
        payLinkStatus: 'FAILED',
        settlementStatus: 'REFUSED',
        supportFlagged: false,
      },
      {
        reference: 'PL-8B',
        kind: 'MATCHED',
        payLinkStatus: 'REJECTED',
        settlementStatus: 'REFUSED',
        supportFlagged: false,
      },
      {
        reference: 'PL-8C',
        kind: 'MATCHED',
        payLinkStatus: 'REFUNDED',
        settlementStatus: 'REFUSED',
        supportFlagged: false,
      },
    ]);
  });

  it('treats equivalent decimal strings as equal amounts', () => {
    expect(
      matcher.match(
        [{ reference: 'PL-9', amount: '350.0', status: 'PAID' }],
        [{ reference: 'PL-9', amount: '350.00', status: 'COMPLETED' }],
      )[0],
    ).toMatchObject({
      reference: 'PL-9',
      kind: 'MATCHED',
    });
  });
});
