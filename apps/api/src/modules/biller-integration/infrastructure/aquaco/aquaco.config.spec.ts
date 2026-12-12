import {
  DEFAULT_AQUACO_BASE_URL,
  DEFAULT_AQUACO_TIMEOUT_MS,
  readAquaCoConfig,
} from './aquaco.config.js';

describe('readAquaCoConfig', () => {
  it('uses the local mock and a 10 second timeout by default', () => {
    expect(readAquaCoConfig({})).toEqual({
      baseUrl: DEFAULT_AQUACO_BASE_URL,
      timeoutMs: DEFAULT_AQUACO_TIMEOUT_MS,
    });
    expect(DEFAULT_AQUACO_BASE_URL).toBe('http://localhost:4002');
    expect(DEFAULT_AQUACO_TIMEOUT_MS).toBe(10_000);
  });

  it('reads and normalizes environment settings', () => {
    expect(
      readAquaCoConfig({
        AQUACO_BASE_URL: ' https://aqua.example/api/// ',
        AQUACO_TIMEOUT_MS: '4000',
      }),
    ).toEqual({ baseUrl: 'https://aqua.example/api', timeoutMs: 4000 });
  });

  it.each(['not a url', 'ftp://aqua.example', 'localhost:4002'])(
    'rejects invalid URLs: %s',
    (value) => {
      expect(() => readAquaCoConfig({ AQUACO_BASE_URL: value })).toThrow(
        /AQUACO_BASE_URL must be an http or https URL/,
      );
    },
  );

  it.each(['0', '-1', '1.5', '12s', '120001'])(
    'rejects invalid timeouts: %s',
    (value) => {
      expect(() => readAquaCoConfig({ AQUACO_TIMEOUT_MS: value })).toThrow(
        /AQUACO_TIMEOUT_MS must be a whole number of milliseconds/,
      );
    },
  );
});
