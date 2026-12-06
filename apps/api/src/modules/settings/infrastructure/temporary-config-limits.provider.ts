import { Inject, Injectable } from '@nestjs/common';
import { limitsConfig, type LimitsConfig } from '../../../config/limits.config.js';
import type { Limits, LimitsLevel, LimitsProvider } from '../application/limits.port.js';

/**
 * TEMPORARY (#37): limits are read from typed config until the
 * runtime-editable settings module lands. Replace this adapter with the
 * DB-backed implementation, delete the config keys, and keep the
 * `LimitsProvider` contract unchanged. Do not add new business rules here.
 */
@Injectable()
export class TemporaryConfigLimitsProvider implements LimitsProvider {
  constructor(
    @Inject(limitsConfig.KEY) private readonly config: LimitsConfig,
  ) {}

  getLimits(level: LimitsLevel): Limits {
    const values = this.config[level];

    return {
      singlePaymentLimit: values.singlePaymentLimit,
      dailyLimit: values.dailyLimit,
    };
  }
}
