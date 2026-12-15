import { randomBytes } from 'node:crypto';
import {
  DEFAULT_TOPUPNET_BASE_URL,
  DEFAULT_TOPUPNET_CALLBACK_MAX_AGE_MS,
  DEFAULT_TOPUPNET_CALLBACK_SECRET,
  DEFAULT_TOPUPNET_CALLBACK_URL,
  DEFAULT_TOPUPNET_TIMEOUT_MS,
  readTopUpNetConfig,
} from './topupnet.config.js';

describe('readTopUpNetConfig', () => {
  it('uses the mock, local callback, shared test secret and timeout by default', () => {
    expect(readTopUpNetConfig({})).toEqual({
      baseUrl: DEFAULT_TOPUPNET_BASE_URL,
      callbackUrl: DEFAULT_TOPUPNET_CALLBACK_URL,
      callbackSecret: DEFAULT_TOPUPNET_CALLBACK_SECRET,
      callbackMaxAgeMs: DEFAULT_TOPUPNET_CALLBACK_MAX_AGE_MS,
      timeoutMs: DEFAULT_TOPUPNET_TIMEOUT_MS,
    });
  });

  it('reads and normalizes its runtime settings', () => {
    expect(
      readTopUpNetConfig({
        TOPUPNET_BASE_URL: ' https://topup.example/api/// ',
        TOPUPNET_CALLBACK_URL: 'https://paylink.example/v1/callbacks/topupnet/',
        TOPUPNET_CALLBACK_SECRET: '  shared-secret  ',
        TOPUPNET_CALLBACK_MAX_AGE_MS: '60000',
        TOPUPNET_TIMEOUT_MS: '5000',
      }),
    ).toEqual({
      baseUrl: 'https://topup.example/api',
      callbackUrl: 'https://paylink.example/v1/callbacks/topupnet',
      callbackSecret: 'shared-secret',
      callbackMaxAgeMs: 60000,
      timeoutMs: 5000,
    });
  });

  it('requires a strong callback secret in production', () => {
    expect(() =>
      readTopUpNetConfig({ NODE_ENV: 'production' }),
    ).toThrow('production requires at least 32 bytes');
    expect(
      readTopUpNetConfig({
        NODE_ENV: 'production',
        TOPUPNET_CALLBACK_SECRET: randomBytes(32).toString('hex'),
      }).callbackSecret,
    ).toHaveLength(64);
  });

  it.each([
    ['TOPUPNET_BASE_URL', 'ftp://topup.example'],
    ['TOPUPNET_CALLBACK_URL', 'not-a-url'],
  ] as const)('rejects invalid %s', (key, value) => {
    expect(() => readTopUpNetConfig({ [key]: value })).toThrow(
      new RegExp(`${key} must be an http or https URL`),
    );
  });

  it.each(['0', '-1', '1.5', '12s', '120001'])(
    'rejects invalid timeout %s',
    (value) => {
      expect(() => readTopUpNetConfig({ TOPUPNET_TIMEOUT_MS: value })).toThrow(
        /TOPUPNET_TIMEOUT_MS must be a whole number of milliseconds/,
      );
    },
  );

  it.each(['0', '-1', '1.5', '24h', String(8 * 86_400_000)])(
    'rejects invalid callback max age %s',
    (value) => {
      expect(() =>
        readTopUpNetConfig({ TOPUPNET_CALLBACK_MAX_AGE_MS: value }),
      ).toThrow(
        /TOPUPNET_CALLBACK_MAX_AGE_MS must be a whole number of milliseconds/,
      );
    },
  );
});
