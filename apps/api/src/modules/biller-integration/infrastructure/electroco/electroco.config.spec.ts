import {
  DEFAULT_ELECTROCO_API_VERSION,
  DEFAULT_ELECTROCO_BASE_URL,
  DEFAULT_ELECTROCO_TIMEOUT_MS,
  readElectroCoConfig,
} from './electroco.config.js';

describe('readElectroCoConfig', () => {
  it('uses the local mock and the 10 second timeout when nothing is set', () => {
    expect(readElectroCoConfig({})).toEqual({
      baseUrl: DEFAULT_ELECTROCO_BASE_URL,
      timeoutMs: DEFAULT_ELECTROCO_TIMEOUT_MS,
      apiVersion: DEFAULT_ELECTROCO_API_VERSION,
    });
    expect(DEFAULT_ELECTROCO_BASE_URL).toBe('http://localhost:4001');
    expect(DEFAULT_ELECTROCO_TIMEOUT_MS).toBe(10_000);
  });

  it('treats empty and blank values as not set', () => {
    expect(
      readElectroCoConfig({
        ELECTROCO_BASE_URL: '',
        ELECTROCO_TIMEOUT_MS: '  ',
      }),
    ).toEqual({
      baseUrl: DEFAULT_ELECTROCO_BASE_URL,
      timeoutMs: DEFAULT_ELECTROCO_TIMEOUT_MS,
      apiVersion: DEFAULT_ELECTROCO_API_VERSION,
    });
  });

  it('reads the base URL and the timeout from the environment', () => {
    expect(
      readElectroCoConfig({
        ELECTROCO_BASE_URL: 'http://mock-billers:4001',
        ELECTROCO_TIMEOUT_MS: '2500',
      }),
    ).toEqual({
      baseUrl: 'http://mock-billers:4001',
      timeoutMs: 2500,
      apiVersion: 'v1',
    });
  });

  it('removes trailing slashes and surrounding spaces from the base URL', () => {
    expect(
      readElectroCoConfig({
        ELECTROCO_BASE_URL: ' https://electroco.example/api// ',
      }).baseUrl,
    ).toBe('https://electroco.example/api');
  });

  describe('a wrong value stops the application at startup', () => {
    it.each([['not a url'], ['ftp://electroco.example'], ['localhost:4001']])(
      'rejects the base URL "%s"',
      (value) => {
        expect(() =>
          readElectroCoConfig({ ELECTROCO_BASE_URL: value }),
        ).toThrow(/ELECTROCO_BASE_URL must be an http or https URL/);
      },
    );

    it.each([['0'], ['-5'], ['1.5'], ['10s'], ['abc'], ['120001']])(
      'rejects the timeout "%s"',
      (value) => {
        expect(() =>
          readElectroCoConfig({ ELECTROCO_TIMEOUT_MS: value }),
        ).toThrow(
          /ELECTROCO_TIMEOUT_MS must be a whole number of milliseconds/,
        );
      },
    );

    it('accepts the largest allowed timeout', () => {
      expect(
        readElectroCoConfig({ ELECTROCO_TIMEOUT_MS: '120000' }).timeoutMs,
      ).toBe(120_000);
    });

    it('rejects an unsupported API version', () => {
      expect(() =>
        readElectroCoConfig({ ELECTROCO_API_VERSION: 'v3' }),
      ).toThrow(/ELECTROCO_API_VERSION must be "v1" or "v2"/);
    });

    it('requires a valid key id and secret when v2 is selected', () => {
      expect(() =>
        readElectroCoConfig({ ELECTROCO_API_VERSION: 'v2' }),
      ).toThrow(/ELECTROCO_V2_KEY_ID must contain/);
      expect(() =>
        readElectroCoConfig({
          ELECTROCO_API_VERSION: 'v2',
          ELECTROCO_V2_KEY_ID: 'paylink-test',
        }),
      ).toThrow(/ELECTROCO_V2_SECRET is required/);

      expect(
        readElectroCoConfig({
          ELECTROCO_API_VERSION: 'v2',
          ELECTROCO_V2_KEY_ID: 'paylink-test',
          ELECTROCO_V2_SECRET: 'test-secret',
        }),
      ).toMatchObject({
        apiVersion: 'v2',
        keyId: 'paylink-test',
        signingSecret: 'test-secret',
      });
    });
  });
});
