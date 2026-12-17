import { Module } from '@nestjs/common';
import { DATABASE_CONNECTION, type Database } from '../../database/index.js';
import {
  AUDIT_TRANSACTION_FACTORY,
  AuditModule,
  type AuditTransactionFactory,
} from '../audit/index.js';
import { LIMITS_PORT } from './application/limits.port.js';
import {
  FRAUD_SETTINGS_PORT,
  SETTINGS_REPOSITORY_PORT,
  SETTINGS_TRANSACTION_PORT,
  type SettingsRepositoryPort,
  type SettingsTransactionPort,
} from './application/settings.port.js';
import { SettingsService } from './application/settings.service.js';
import { SettingsController } from './api/settings.controller.js';
import { DrizzleFraudSettingsProvider } from './infrastructure/drizzle-fraud-settings.provider.js';
import { DrizzleSettingsRepository } from './infrastructure/drizzle-settings.repository.js';
import { DrizzleSettingsTransaction } from './infrastructure/drizzle-settings.transaction.js';
import { TemporaryConfigLimitsProvider } from './infrastructure/temporary-config-limits.provider.js';

/**
 * Read side for account limits. The implementation is deliberately a
 * temporary typed-config adapter until #37 lands the settings module.
 */
@Module({
  imports: [AuditModule],
  controllers: [SettingsController],
  providers: [
    TemporaryConfigLimitsProvider,
    { provide: LIMITS_PORT, useExisting: TemporaryConfigLimitsProvider },
    {
      provide: DrizzleSettingsRepository,
      useFactory: (db: Database): DrizzleSettingsRepository =>
        new DrizzleSettingsRepository(db),
      inject: [DATABASE_CONNECTION],
    },
    {
      provide: SETTINGS_REPOSITORY_PORT,
      useExisting: DrizzleSettingsRepository,
    },
    {
      provide: DrizzleSettingsTransaction,
      useFactory: (
        db: Database,
        auditFactory: AuditTransactionFactory,
      ): DrizzleSettingsTransaction =>
        new DrizzleSettingsTransaction(db, auditFactory),
      inject: [DATABASE_CONNECTION, AUDIT_TRANSACTION_FACTORY],
    },
    {
      provide: SETTINGS_TRANSACTION_PORT,
      useExisting: DrizzleSettingsTransaction,
    },
    {
      provide: DrizzleFraudSettingsProvider,
      useFactory: (
        repository: SettingsRepositoryPort,
      ): DrizzleFraudSettingsProvider =>
        new DrizzleFraudSettingsProvider(repository),
      inject: [SETTINGS_REPOSITORY_PORT],
    },
    {
      provide: FRAUD_SETTINGS_PORT,
      useExisting: DrizzleFraudSettingsProvider,
    },
    {
      provide: SettingsService,
      useFactory: (
        repository: SettingsRepositoryPort,
        transactions: SettingsTransactionPort,
      ): SettingsService => new SettingsService(repository, transactions),
      inject: [SETTINGS_REPOSITORY_PORT, SETTINGS_TRANSACTION_PORT],
    },
  ],
  exports: [LIMITS_PORT, FRAUD_SETTINGS_PORT, SettingsService],
})
export class SettingsModule {}
