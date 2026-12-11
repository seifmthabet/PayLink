import { describe, expect, it } from 'vitest';
import { BILLER_DEFINITIONS } from '../src/billers/index.js';
import type { BillerDefinition } from '../src/billers/biller-definition.js';
import { resolveHost, resolveListeners } from '../src/config.js';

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

    expect(listeners.map(({ definition, port }) => [definition.code, port])).toEqual([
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
    const listeners = resolveListeners(BILLER_DEFINITIONS, { MOCK_ELECTROCO_PORT: '' });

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
    const envVars = BILLER_DEFINITIONS.map((definition) => definition.portEnvVar);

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
