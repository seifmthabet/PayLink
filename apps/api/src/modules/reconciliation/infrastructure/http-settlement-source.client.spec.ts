import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpSettlementSourceClient } from './http-settlement-source.client.js';
import {
  DEFAULT_SETTLEMENT_BASE_URLS,
  readSettlementIngestionConfig,
} from './settlement-ingestion.config.js';

describe('HttpSettlementSourceClient', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['ELECTROCO', '/v1/settlements', DEFAULT_SETTLEMENT_BASE_URLS.ELECTROCO],
    ['AQUACO', '/settlements', DEFAULT_SETTLEMENT_BASE_URLS.AQUACO],
    ['TOPUPNET', '/v1/settlements', DEFAULT_SETTLEMENT_BASE_URLS.TOPUPNET],
    ['NETCO', '/v1/settlements', DEFAULT_SETTLEMENT_BASE_URLS.NETCO],
  ] as const)(
    'fetches the %s settlement endpoint for the requested date',
    async (billerCode, path, baseUrl) => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          'reference,biller_reference,account_ref,amount,status,timestamp\n',
          {
            headers: { 'content-type': 'text/csv; charset=utf-8' },
          },
        ),
      );
      vi.stubGlobal('fetch', fetchMock);
      const client = new HttpSettlementSourceClient(
        readSettlementIngestionConfig({}),
      );

      const file = await client.fetch(billerCode, '2026-12-01');

      expect(file.fileName).toBe(`${billerCode.toLowerCase()}-2026-12-01.csv`);
      expect(file.content).toContain('reference,biller_reference');
      expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
        `${baseUrl}${path}?date=2026-12-01`,
      );
    },
  );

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
    const client = new HttpSettlementSourceClient(
      readSettlementIngestionConfig({}),
    );

    await expect(client.fetch('NETCO', '2026-12-01')).rejects.toThrow(
      'text/csv',
    );
    await expect(client.fetch('NETCO', '2026-12-01')).rejects.toThrow('503');
  });

  it('uses the existing biller endpoint defaults and validates settings', () => {
    const config = readSettlementIngestionConfig({});

    expect(config.baseUrls).toEqual(DEFAULT_SETTLEMENT_BASE_URLS);
    expect(config.pollIntervalMs).toBe(60_000);
    expect(() =>
      readSettlementIngestionConfig({
        AQUACO_BASE_URL: 'ftp://invalid.example',
      }),
    ).toThrow('AQUACO_BASE_URL');
  });
});
