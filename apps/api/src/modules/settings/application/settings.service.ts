import {
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import {
  FRAUD_SETTING_KEYS,
  fraudSettingsFromRecords,
  normalizeFraudSettingValue,
  type FraudSettingKey,
  type FraudSettings,
} from '../domain/fraud-settings.js';
import type {
  SettingRecord,
  SettingValue,
  SettingsRepositoryPort,
  SettingsTransactionPort,
} from './settings.port.js';

export interface SettingView {
  readonly key: string;
  readonly value: SettingValue;
  readonly type: 'string' | 'number' | 'integer' | 'boolean';
  readonly description?: string;
  readonly updatedAt: Date;
  readonly updatedBy: string | null;
}

export interface SettingList {
  readonly data: SettingView[];
}

export class SettingsService {
  constructor(
    private readonly repository: SettingsRepositoryPort,
    private readonly transactions: SettingsTransactionPort,
  ) {}

  async list(): Promise<SettingList> {
    return { data: (await this.repository.list()).map(toSettingView) };
  }

  async update(
    key: string,
    value: SettingValue,
    actorId: string,
  ): Promise<SettingView> {
    if (!isFraudSettingKey(key)) {
      throw new DomainValidationError(
        'This setting key is not supported.',
        'SETTING_KEY_NOT_SUPPORTED',
        { key },
      );
    }

    return this.transactions.run(async ({ settings, audit }) => {
      const rows = await settings.findByKeysForUpdate([...FRAUD_SETTING_KEYS]);
      const current = new Map(rows.map((row) => [row.key, row]));
      const old = current.get(key);
      if (!old) {
        throw new EntityNotFoundError(
          'The setting was not found.',
          'SETTING_NOT_FOUND',
          { key },
        );
      }

      const normalized = normalizeFraudSettingValue(key, value as string | number);
      const candidate = fraudSettingsFromRecords(
        FRAUD_SETTING_KEYS.map((settingKey) => ({
          key: settingKey,
          value:
            settingKey === key
              ? normalized
              : requireSettingValue(current, settingKey),
        })),
      );

      const updated = await settings.update({
        key,
        value: normalized,
        type: 'string',
        updatedBy: actorId,
      });

      await audit.record({
        action: 'admin.setting.changed',
        entityType: 'settings',
        entityId: key,
        actorId,
        actorType: 'ADMIN',
        reason: 'Fraud setting updated',
        details: {
          before: old.value,
          after: candidateValue(candidate, key),
        },
      });

      return toSettingView(updated);
    });
  }
}

function isFraudSettingKey(key: string): key is FraudSettingKey {
  return (FRAUD_SETTING_KEYS as readonly string[]).includes(key);
}

function requireSettingValue(
  rows: ReadonlyMap<string, SettingRecord>,
  key: FraudSettingKey,
): string {
  const row = rows.get(key);
  if (!row) {
    throw new EntityNotFoundError(
      'The setting was not found.',
      'SETTING_NOT_FOUND',
      { key },
    );
  }
  return row.value;
}

function candidateValue(settings: FraudSettings, key: FraudSettingKey): string {
  if (key === 'fraud.basic_daily_limit') return settings.basicDailyLimit;
  if (key === 'fraud.verified_daily_limit') return settings.verifiedDailyLimit;
  if (key === 'fraud.minimum_payment_amount') {
    return settings.minimumPaymentAmount;
  }
  return settings.maximumPaymentAmount;
}

function toSettingView(record: SettingRecord): SettingView {
  let value: SettingValue;
  if (record.type === 'boolean') {
    value = record.value === 'true';
  } else if (record.type === 'integer') {
    value = Number.parseInt(record.value, 10);
  } else if (record.type === 'number') {
    value = Number(record.value);
  } else {
    value = record.value;
  }

  return {
    key: record.key,
    value,
    type: record.type,
    ...(record.description ? { description: record.description } : {}),
    updatedAt: record.updatedAt,
    updatedBy: record.updatedBy,
  };
}
