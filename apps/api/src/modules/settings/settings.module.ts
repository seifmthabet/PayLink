import { Module } from '@nestjs/common';
import { LIMITS_PORT } from './application/limits.port.js';
import { TemporaryConfigLimitsProvider } from './infrastructure/temporary-config-limits.provider.js';

/**
 * Read side for account limits. The implementation is deliberately a
 * temporary typed-config adapter until #37 lands the settings module.
 */
@Module({
  providers: [
    TemporaryConfigLimitsProvider,
    { provide: LIMITS_PORT, useExisting: TemporaryConfigLimitsProvider },
  ],
  exports: [LIMITS_PORT],
})
export class SettingsModule {}
