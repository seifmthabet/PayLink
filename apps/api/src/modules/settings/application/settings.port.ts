import type { FraudSettings } from '../domain/fraud-settings.js';

export const SETTINGS_REPOSITORY_PORT = Symbol('SETTINGS_REPOSITORY_PORT');
export const SETTINGS_TRANSACTION_PORT = Symbol('SETTINGS_TRANSACTION_PORT');
export const FRAUD_SETTINGS_PORT = Symbol('FRAUD_SETTINGS_PORT');

export type SettingType = 'string' | 'number' | 'integer' | 'boolean';
export type SettingValue = string | number | boolean;

export interface SettingRecord {
  readonly key: string;
  readonly value: string;
  readonly type: SettingType;
  readonly description: string | null;
  readonly updatedAt: Date;
  readonly updatedBy: string | null;
}

export interface SettingsRepositoryPort {
  list(): Promise<SettingRecord[]>;
  findByKeys(keys: readonly string[]): Promise<SettingRecord[]>;
  findByKeysForUpdate(keys: readonly string[]): Promise<SettingRecord[]>;
  update(input: {
    readonly key: string;
    readonly value: string;
    readonly type: SettingType;
    readonly updatedBy: string;
  }): Promise<SettingRecord>;
}

export interface SettingsTransactionContext {
  readonly settings: SettingsRepositoryPort;
  readonly audit: {
    record(input: {
      readonly action: string;
      readonly entityType: string;
      readonly entityId: string;
      readonly actorId: string | null;
      readonly actorType: 'USER' | 'ADMIN' | 'SYSTEM';
      readonly reason?: string | null;
      readonly details?: Record<string, unknown>;
      readonly correlationId?: string | null;
    }): Promise<void>;
  };
}

export interface SettingsTransactionPort {
  run<T>(
    work: (context: SettingsTransactionContext) => Promise<T>,
  ): Promise<T>;
}

export interface FraudSettingsProvider {
  getFraudSettings(): Promise<FraudSettings>;
}
