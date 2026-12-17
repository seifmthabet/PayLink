import {
  fraudSettingsFromRecords,
  type FraudSettings,
} from '../domain/fraud-settings.js';
import { FRAUD_SETTING_KEYS } from '../domain/fraud-settings.js';
import type {
  FraudSettingsProvider,
  SettingsRepositoryPort,
} from '../application/settings.port.js';

export class DrizzleFraudSettingsProvider
  implements FraudSettingsProvider
{
  constructor(private readonly repository: SettingsRepositoryPort) {}

  async getFraudSettings(): Promise<FraudSettings> {
    const records = await this.repository.findByKeys([...FRAUD_SETTING_KEYS]);
    return fraudSettingsFromRecords(
      records
        .filter((record) =>
          (FRAUD_SETTING_KEYS as readonly string[]).includes(record.key),
        )
        .map((record) => ({
          key: record.key as (typeof FRAUD_SETTING_KEYS)[number],
          value: record.value,
        })),
    );
  }
}
