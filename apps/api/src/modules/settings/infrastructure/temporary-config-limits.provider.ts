import { Inject, Injectable } from '@nestjs/common';
import { limitsConfig, type LimitsConfig } from '../../../config/limits.config.js';
import type { Limits, LimitsLevel, LimitsProvider } from '../application/limits.port.js';
import { DomainValidationError } from '../../../common/errors/domain.error.js';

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
    validateLimitValue(values.singlePaymentLimit, 'singlePaymentLimit');
    validateLimitValue(values.dailyLimit, 'dailyLimit');

    return {
      singlePaymentLimit: values.singlePaymentLimit,
      dailyLimit: values.dailyLimit,
    };
  }
}

function validateLimitValue(value: string, setting: string): void {
  const normalized = value.trim();
  if (
    !/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(normalized) ||
    normalized === '0' ||
    normalized === '0.00'
  ) {
    throw new DomainValidationError(
      `The ${setting} setting must be a positive EGP amount.`,
      'LIMIT_SETTING_INVALID',
      { setting },
    );
  }
}
