import { readFileSync } from 'node:fs';
import type { LimitsConfig } from '../../../config/limits.config.js';
import { TemporaryConfigLimitsProvider } from './temporary-config-limits.provider.js';

const config: LimitsConfig = {
  basic: { singlePaymentLimit: '5000.00', dailyLimit: '20000.00' },
  verified: { singlePaymentLimit: '50000.00', dailyLimit: '200000.00' },
};

describe('TemporaryConfigLimitsProvider', () => {
  const provider = new TemporaryConfigLimitsProvider(config);

  it('maps each verification level to its configured limits', () => {
    expect(provider.getLimits('basic')).toEqual(config.basic);
    expect(provider.getLimits('verified')).toEqual(config.verified);
  });

  it('keeps the TEMPORARY (#37) marker so the adapter is replaced on purpose', () => {
    const source = readFileSync(
      new URL('./temporary-config-limits.provider.ts', import.meta.url),
      'utf8',
    );

    expect(source).toContain('TEMPORARY (#37)');
  });
});
