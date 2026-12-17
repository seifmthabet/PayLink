import { Money } from '@repo/shared-kernel';

import { DomainValidationError } from '../../../common/errors/domain.error.js';

export const FRAUD_SETTING_KEYS = [
  'fraud.basic_daily_limit',
  'fraud.verified_daily_limit',
  'fraud.minimum_payment_amount',
  'fraud.maximum_payment_amount',
] as const;

export type FraudSettingKey = (typeof FRAUD_SETTING_KEYS)[number];

export interface FraudSettings {
  readonly basicDailyLimit: string;
  readonly verifiedDailyLimit: string;
  readonly minimumPaymentAmount: string;
  readonly maximumPaymentAmount: string;
}

export interface FraudSettingRecord {
  readonly key: FraudSettingKey;
  readonly value: string;
}

export function normalizeFraudSettingValue(
  key: FraudSettingKey,
  value: string | number,
): string {
  const normalized = String(value).trim();
  if (
    !/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(normalized) ||
    normalized === '0' ||
    normalized === '0.00'
  ) {
    throw new DomainValidationError(
      `The ${key} setting must be a positive EGP amount.`,
      'FRAUD_SETTING_INVALID',
      { key },
    );
  }
  return new Money(normalized, 'EGP').toFixed(2);
}

export function validateFraudSettings(
  settings: FraudSettings,
): FraudSettings {
  const basicDailyLimit = normalizeFraudSettingValue(
    'fraud.basic_daily_limit',
    settings.basicDailyLimit,
  );
  const verifiedDailyLimit = normalizeFraudSettingValue(
    'fraud.verified_daily_limit',
    settings.verifiedDailyLimit,
  );
  const minimumPaymentAmount = normalizeFraudSettingValue(
    'fraud.minimum_payment_amount',
    settings.minimumPaymentAmount,
  );
  const maximumPaymentAmount = normalizeFraudSettingValue(
    'fraud.maximum_payment_amount',
    settings.maximumPaymentAmount,
  );

  if (
    new Money(minimumPaymentAmount, 'EGP').isGreaterThan(
      new Money(maximumPaymentAmount, 'EGP'),
    )
  ) {
    throw new DomainValidationError(
      'The minimum payment amount cannot exceed the maximum.',
      'FRAUD_SETTING_RANGE_INVALID',
      {
        minimumPaymentAmount,
        maximumPaymentAmount,
      },
    );
  }

  return {
    basicDailyLimit,
    verifiedDailyLimit,
    minimumPaymentAmount,
    maximumPaymentAmount,
  };
}

export function fraudSettingsFromRecords(
  records: readonly FraudSettingRecord[],
): FraudSettings {
  const values = new Map(records.map((record) => [record.key, record.value]));
  const get = (key: FraudSettingKey): string => {
    const value = values.get(key);
    if (value === undefined) {
      throw new DomainValidationError(
        `The ${key} setting is missing.`,
        'FRAUD_SETTING_MISSING',
        { key },
      );
    }
    return value;
  };

  return validateFraudSettings({
    basicDailyLimit: get('fraud.basic_daily_limit'),
    verifiedDailyLimit: get('fraud.verified_daily_limit'),
    minimumPaymentAmount: get('fraud.minimum_payment_amount'),
    maximumPaymentAmount: get('fraud.maximum_payment_amount'),
  });
}
