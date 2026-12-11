import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.js';
import { BILLER_DEFINITIONS } from '../src/billers/index.js';
import type { BillerDefinition } from '../src/billers/biller-definition.js';
import { resolveHost, resolveListeners } from '../src/config.js';

describe('mock-billers configuration', () => {
  it('uses defaults while allowing ephemeral listener ports and disabling NetCo', () => {
    const config = loadConfig({
      CONTROL_PORT: '0',
      ELECTROCO_PORT: '0',
      AQUACO_PORT: '0',
      TOPUPNET_PORT: '0',
      NETCO_PORT: 'off',
    });

    expect(config.controlPort).toBe(0);
    expect(config.electrocoPort).toBe(0);
    expect(config.netcoPort).toBeNull();
    expect(config.tzBusiness).toBe('Africa/Cairo');
    expect(config.electrocoV2Keys['paylink-test']).toBe(
      'test-secret-electroco-v2',
    );
  });

  it('collects invalid values and duplicate fixed ports before failing startup', () => {
    try {
      loadConfig({
        CONTROL_PORT: '70000',
        ELECTROCO_PORT: '4100',
        AQUACO_PORT: '4100',
        AQUACO_MIN_DELAY_MS: '5000',
        AQUACO_MAX_DELAY_MS: '1000',
        SEED_ON_START: 'sometimes',
        TZ_BUSINESS: 'Not/A_Timezone',
      });
      throw new Error('Expected invalid configuration to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).problems).toEqual(
        expect.arrayContaining([
          expect.stringContaining('CONTROL_PORT'),
          expect.stringContaining('ELECTROCO_PORT and AQUACO_PORT'),
          expect.stringContaining('AQUACO_MIN_DELAY_MS'),
          expect.stringContaining('SEED_ON_START'),
          expect.stringContaining('TZ_BUSINESS'),
        ]),
      );
    }
  });
});

const fake = (code: string, defaultPort: number): BillerDefinition => ({
  code,
  name: code,
  defaultPort,
  portEnvVar: `MOCK_${code}_PORT`,
  register: () => undefined,
  reset: () => undefined,
});

describe('resolveListeners', () => {
  it('gives each real biller its own default port', () => {
    const listeners = resolveListeners(BILLER_DEFINITIONS, {});

    expect(
      listeners.map(({ definition, port }) => [definition.code, port]),
    ).toEqual([
      ['ELECTROCO', 4001],
      ['AQUACO', 4002],
      ['TOPUPNET', 4003],
    ]);
  });

  it('lets an environment variable override one port', () => {
    const listeners = resolveListeners(BILLER_DEFINITIONS, {
      MOCK_AQUACO_PORT: '5002',
    });

    expect(listeners.map(({ port }) => port)).toEqual([4001, 5002, 4003]);
  });

  it('treats an empty variable as not set', () => {
    const listeners = resolveListeners(BILLER_DEFINITIONS, {
      MOCK_ELECTROCO_PORT: '',
    });

    expect(listeners[0]?.port).toBe(4001);
  });

  it.each(['abc', '0', '65536', '-1', '40.5', ' 4001'])(
    'rejects the malformed port "%s"',
    (raw) => {
      expect(() =>
        resolveListeners(BILLER_DEFINITIONS, { MOCK_ELECTROCO_PORT: raw }),
      ).toThrow(/MOCK_ELECTROCO_PORT must be a port number/);
    },
  );

  it('rejects two billers on one port', () => {
    expect(() =>
      resolveListeners([fake('A', 5000), fake('B', 5000)], {}),
    ).toThrow('A and B cannot both listen on port 5000');
  });

  it('rejects an override that collides with another biller', () => {
    expect(() =>
      resolveListeners(BILLER_DEFINITIONS, { MOCK_AQUACO_PORT: '4001' }),
    ).toThrow(/cannot both listen on port 4001/);
  });
});

describe('BILLER_DEFINITIONS', () => {
  it('has unique codes and unique env variables', () => {
    const codes = BILLER_DEFINITIONS.map((definition) => definition.code);
    const envVars = BILLER_DEFINITIONS.map(
      (definition) => definition.portEnvVar,
    );

    expect(new Set(codes).size).toBe(codes.length);
    expect(new Set(envVars).size).toBe(envVars.length);
  });
});

describe('resolveHost', () => {
  it('listens on all interfaces by default, so other containers can connect', () => {
    expect(resolveHost({})).toBe('0.0.0.0');
  });

  it('can be overridden', () => {
    expect(resolveHost({ MOCK_BILLERS_HOST: '127.0.0.1' })).toBe('127.0.0.1');
  });
});
