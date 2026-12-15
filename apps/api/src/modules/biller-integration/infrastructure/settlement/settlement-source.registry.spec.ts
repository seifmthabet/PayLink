import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSettlementSourceRegistry } from './settlement-source.registry.js';

const HEADER = 'reference,biller_reference,account_ref,amount,status,timestamp';
const ROW = 'PL-1,RCPT-1,ACCOUNT-1,350.00,PAID,2026-12-01T10:00:00.000Z';

describe('createSettlementSourceRegistry', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('registers every supported biller settlement source', () => {
    const registry = createSettlementSourceRegistry({});

    expect(registry.sources.map((source) => source.billerCode)).toEqual([
      'ELECTROCO',
      'AQUACO',
      'TOPUPNET',
      'NETCO',
    ]);
  });

  it.each([
    ['ELECTROCO', '/v1/settlements'],
    ['AQUACO', '/settlements'],
    ['TOPUPNET', '/v1/settlements'],
    ['NETCO', '/v1/settlements'],
  ] as const)(
    'fetches %s using its provider endpoint and timeout config',
    async (billerCode, path) => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(`${HEADER}\n${ROW}\n`, {
          headers: { 'content-type': 'text/csv' },
        }),
      );
      vi.stubGlobal('fetch', fetchMock);
      const registry = createSettlementSourceRegistry({
        ELECTROCO_BASE_URL: 'https://electro.example',
        AQUACO_BASE_URL: 'https://aqua.example',
        TOPUPNET_BASE_URL: 'https://topup.example',
        NETCO_BASE_URL: 'https://netco.example',
        ELECTROCO_TIMEOUT_MS: '2000',
        AQUACO_TIMEOUT_MS: '2000',
        TOPUPNET_TIMEOUT_MS: '2000',
        NETCO_TIMEOUT_MS: '2000',
      });
      const source = registry.byCode(billerCode);
      expect(source).toBeDefined();

      await source!.fetch('2026-12-01');

      expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
        `https://${billerCode === 'ELECTROCO' ? 'electro' : billerCode === 'AQUACO' ? 'aqua' : billerCode === 'TOPUPNET' ? 'topup' : 'netco'}.example${path}?date=2026-12-01`,
      );
    },
  );

  it('validates provider and legacy settlement timeout settings', () => {
    expect(() =>
      createSettlementSourceRegistry({
        AQUACO_BASE_URL: 'ftp://invalid.example',
      }),
    ).toThrow('AQUACO_BASE_URL');
    expect(() =>
      createSettlementSourceRegistry({ SETTLEMENT_INGESTION_TIMEOUT_MS: '0' }),
    ).toThrow('SETTLEMENT_INGESTION_TIMEOUT_MS');
  });
});
