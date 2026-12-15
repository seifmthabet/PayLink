import { afterEach, describe, expect, it, vi } from 'vitest';

import { AquaCoSettlementSource } from '../aquaco/aquaco-settlement.source.js';
import { ElectroCoSettlementSource } from '../electroco/electroco-settlement.source.js';
import { NetCoSettlementSource } from '../netco/netco-settlement.source.js';
import { TopUpNetSettlementSource } from '../topupnet/topupnet-settlement.source.js';

const CONFIG = {
  baseUrl: 'http://biller.example',
  timeoutMs: 5000,
};
const HEADER = 'reference,biller_reference,account_ref,amount,status,timestamp';
const ROW = 'PL-1,RCPT-1,ACCOUNT-1,350.00,PAID,2026-12-01T10:00:00.000Z';

describe('settlement sources', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['AquaCo', new AquaCoSettlementSource(CONFIG)],
    ['TopUpNet', new TopUpNetSettlementSource(CONFIG)],
    ['NetCo', new NetCoSettlementSource(CONFIG)],
  ])('normalizes %s settlement rows', (_name, source) => {
    expect(source.parse(`${HEADER}\n${ROW}\n`)).toEqual([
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

    expect(new ElectroCoSettlementSource(CONFIG).parse(csv)[0]?.amount).toBe(
      '123.45',
    );
  });

  it('handles quoted CSV cells and empty biller references', () => {
    const csv =
      `${HEADER}\n` +
      `"PL,3",,"ACCOUNT ""3""",1.20,REFUSED,2026-12-01T10:00:00Z\n`;

    expect(new ElectroCoSettlementSource(CONFIG).parse(csv)[0]).toMatchObject({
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
    expect(() => new NetCoSettlementSource(CONFIG).parse(csv)).toThrow();
  });

  it.each([
    ['AQUACO', new AquaCoSettlementSource(CONFIG), '/settlements'],
    ['ELECTROCO', new ElectroCoSettlementSource(CONFIG), '/v1/settlements'],
    ['TOPUPNET', new TopUpNetSettlementSource(CONFIG), '/v1/settlements'],
    ['NETCO', new NetCoSettlementSource(CONFIG), '/v1/settlements'],
  ])('fetches and parses the %s settlement endpoint', async (
    billerCode,
    source,
    path,
  ) => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(`${HEADER}\n${ROW}\n`, {
        headers: { 'content-type': 'text/csv; charset=utf-8' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const file = await source.fetch('2026-12-01');

    expect(file.fileName).toBe(`${billerCode.toLowerCase()}-2026-12-01.csv`);
    expect(file.content).toContain('reference,biller_reference');
    expect(file.items).toHaveLength(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      `http://biller.example${path}?date=2026-12-01`,
    );
  });

  it('rejects non-CSV and unsuccessful responses', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('{}', {
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response('unavailable', {
          status: 503,
          headers: { 'content-type': 'text/plain' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const source = new NetCoSettlementSource(CONFIG);

    await expect(source.fetch('2026-12-01')).rejects.toThrow('text/csv');
    await expect(source.fetch('2026-12-01')).rejects.toThrow('503');
  });
});
