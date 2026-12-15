import { readSettlementIngestionConfig } from './settlement-ingestion.config.js';

describe('readSettlementIngestionConfig', () => {
  it('uses the business timezone and one-minute polling by default', () => {
    expect(readSettlementIngestionConfig({})).toEqual({
      pollIntervalMs: 60_000,
      timeZone: 'Africa/Cairo',
    });
  });

  it('validates timezone and poll interval settings', () => {
    expect(() =>
      readSettlementIngestionConfig({ TZ_BUSINESS: 'Not/AZone' }),
    ).toThrow('TZ_BUSINESS');
    expect(() =>
      readSettlementIngestionConfig({ SETTLEMENT_INGESTION_POLL_INTERVAL_MS: '0' }),
    ).toThrow('SETTLEMENT_INGESTION_POLL_INTERVAL_MS');
  });
});
