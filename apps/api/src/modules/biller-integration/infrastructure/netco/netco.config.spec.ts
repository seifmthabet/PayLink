import {
  DEFAULT_NETCO_BASE_URL,
  DEFAULT_NETCO_LEASE_MS,
  DEFAULT_NETCO_MAX_RETRY_DELAY_MS,
  DEFAULT_NETCO_POLL_INTERVAL_MS,
  DEFAULT_NETCO_RETRY_DELAY_MS,
  DEFAULT_NETCO_TIMEOUT_MS,
  DEFAULT_NETCO_TIME_ZONE,
  DEFAULT_NETCO_UPLOAD_TIME,
  readNetCoConfig,
} from './netco.config.js';

describe('readNetCoConfig', () => {
  it('uses the daily Cairo batch defaults', () => {
    expect(readNetCoConfig({})).toEqual({
      baseUrl: DEFAULT_NETCO_BASE_URL,
      timeoutMs: DEFAULT_NETCO_TIMEOUT_MS,
      pollIntervalMs: DEFAULT_NETCO_POLL_INTERVAL_MS,
      retryDelayMs: DEFAULT_NETCO_RETRY_DELAY_MS,
      maxRetryDelayMs: DEFAULT_NETCO_MAX_RETRY_DELAY_MS,
      leaseMs: DEFAULT_NETCO_LEASE_MS,
      uploadTime: DEFAULT_NETCO_UPLOAD_TIME,
      timeZone: DEFAULT_NETCO_TIME_ZONE,
    });
  });

  it('normalizes the biller URL and reads an explicit schedule', () => {
    expect(
      readNetCoConfig({
        NETCO_BASE_URL: 'https://netco.example/',
        NETCO_BATCH_UPLOAD_TIME: '02:30',
        TZ_BUSINESS: 'UTC',
        NETCO_BATCH_POLL_INTERVAL_MS: '5000',
      }),
    ).toMatchObject({
      baseUrl: 'https://netco.example',
      uploadTime: '02:30',
      timeZone: 'UTC',
      pollIntervalMs: 5000,
    });
  });

  it.each([
    ['NETCO_BASE_URL', 'ftp://netco.example'],
    ['NETCO_BATCH_UPLOAD_TIME', '24:00'],
    ['TZ_BUSINESS', 'not-a-time-zone'],
    ['NETCO_TIMEOUT_MS', '0'],
    ['NETCO_BATCH_POLL_INTERVAL_MS', '1'],
    ['NETCO_BATCH_LEASE_MS', '10000'],
    ['NETCO_BATCH_MAX_RETRY_DELAY_MS', '1000'],
  ])('rejects invalid %s', (key, value) => {
    expect(() => readNetCoConfig({ [key]: value })).toThrow();
  });
});
