import { describe, expect, it } from 'vitest';
import {
  AquaCoSettlementAdapter,
  ElectroCoSettlementAdapter,
  NetCoSettlementAdapter,
  TopUpNetSettlementAdapter,
} from './settlement-adapters.js';

const HEADER = 'reference,biller_reference,account_ref,amount,status,timestamp';
const ROW = 'PL-1,RCPT-1,ACCOUNT-1,350.00,PAID,2026-12-01T10:00:00.000Z';

describe('settlement adapters', () => {
  it.each([
    ['AquaCo', new AquaCoSettlementAdapter()],
    ['TopUpNet', new TopUpNetSettlementAdapter()],
    ['NetCo', new NetCoSettlementAdapter()],
  ])('normalizes %s settlement rows', (_name, adapter) => {
    expect(adapter.parse(`${HEADER}\n${ROW}\n`)).toEqual([
      {
        reference: 'PL-1',
        billerReference: 'RCPT-1',
        accountReference: 'ACCOUNT-1',
        amount: '350.00',
        status: 'PAID',
        settledAt: '2026-12-01T10:00:00.000Z',
      },
    ]);
  });

  it('parses ElectroCo v2 piasters without floating-point conversion', () => {
    const csv =
      'reference,biller_reference,account_ref,amount_piasters,status,timestamp\n' +
      'PL-2,RCPT-2,ACCOUNT-2,12345,PAID,2026-12-01T10:00:00.000Z\n';

    expect(new ElectroCoSettlementAdapter().parse(csv)[0]?.amount).toBe(
      '123.45',
    );
  });

  it('handles quoted CSV cells and empty biller references', () => {
    const csv =
      `${HEADER}\n` +
      `"PL,3",,"ACCOUNT ""3""",1.20,REFUSED,2026-12-01T10:00:00Z\n`;

    expect(new ElectroCoSettlementAdapter().parse(csv)[0]).toMatchObject({
      reference: 'PL,3',
      billerReference: null,
      accountReference: 'ACCOUNT "3"',
      amount: '1.20',
      status: 'REFUSED',
    });
  });

  it.each([
    ['unexpected header', `${HEADER.replace('amount', 'total')}\n${ROW}`],
    ['duplicate reference', `${HEADER}\n${ROW}\n${ROW}`],
    [
      'invalid amount',
      `${HEADER}\nPL-1,RCPT-1,ACCOUNT-1,1.001,PAID,2026-12-01T10:00:00Z`,
    ],
    [
      'invalid status',
      `${HEADER}\nPL-1,RCPT-1,ACCOUNT-1,1.00,UNKNOWN,2026-12-01T10:00:00Z`,
    ],
    [
      'invalid timestamp',
      `${HEADER}\nPL-1,RCPT-1,ACCOUNT-1,1.00,PAID,not-a-time`,
    ],
    [
      'invalid calendar date',
      `${HEADER}\nPL-1,RCPT-1,ACCOUNT-1,1.00,PAID,2026-02-31T10:00:00Z`,
    ],
  ])('rejects %s', (_name, csv) => {
    expect(() => new NetCoSettlementAdapter().parse(csv)).toThrow();
  });
});
