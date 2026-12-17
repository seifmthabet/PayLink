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
});
