import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.js';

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
