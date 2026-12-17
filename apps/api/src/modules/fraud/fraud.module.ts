import { Module } from '@nestjs/common';
import { SystemClock, type Clock } from '@repo/shared-kernel';

import {
  AUDIT_TRANSACTION_FACTORY,
  AuditModule,
  type AuditTransactionFactory,
} from '../audit/index.js';
import { DATABASE_CONNECTION, type Database } from '../../database/index.js';
import { CheckAccountPaymentBlockUseCase } from './application/check-account-payment-block.use-case.js';
import { CreateAccountPaymentBlockUseCase } from './application/create-account-payment-block.use-case.js';
import { EvaluatePaymentVelocityUseCase } from './application/evaluate-payment-velocity.use-case.js';
import {
  FRAUD_PAYMENT_ELIGIBILITY_PORT,
  FRAUD_REPOSITORY,
  type FraudRepositoryPort,
} from './application/fraud.port.js';
import { DrizzleFraudRepository } from './infrastructure/drizzle-fraud.repository.js';
import { DrizzleAccountLimitRepository } from './infrastructure/drizzle-account-limit.repository.js';
import { ReserveAccountLimitUseCase } from './application/reserve-account-limit.use-case.js';
import { FRAUD_ACCOUNT_LIMIT_PORT } from './application/account-limit.port.js';
import {
  AccountsModule,
  ACCOUNT_VERIFICATION_PORT,
  type AccountVerificationPort,
} from '../accounts/index.js';
import {
  SettingsModule,
  FRAUD_SETTINGS_PORT,
  LIMITS_PORT,
  type FraudSettingsProvider,
  type LimitsProvider,
} from '../settings/index.js';
import { PaymentsModule } from '../payments/index.js';
import { WalletsModule } from '../wallets/index.js';

const FRAUD_CLOCK = Symbol('FRAUD_CLOCK');

@Module({
  imports: [
    AuditModule,
    AccountsModule,
    SettingsModule,
    PaymentsModule,
    WalletsModule,
  ],
  providers: [
    { provide: FRAUD_CLOCK, useValue: new SystemClock() },
    {
      provide: DrizzleFraudRepository,
      useFactory: (
        db: Database,
        auditFactory: AuditTransactionFactory,
      ): DrizzleFraudRepository => new DrizzleFraudRepository(db, auditFactory),
      inject: [DATABASE_CONNECTION, AUDIT_TRANSACTION_FACTORY],
    },
    {
      provide: FRAUD_REPOSITORY,
      useExisting: DrizzleFraudRepository,
    },
    {
      provide: CheckAccountPaymentBlockUseCase,
      useFactory: (
        repository: FraudRepositoryPort,
        clock: Clock,
      ): CheckAccountPaymentBlockUseCase =>
        new CheckAccountPaymentBlockUseCase(repository, clock),
      inject: [FRAUD_REPOSITORY, FRAUD_CLOCK],
    },
    {
      provide: CreateAccountPaymentBlockUseCase,
      useFactory: (
        repository: FraudRepositoryPort,
        clock: Clock,
      ): CreateAccountPaymentBlockUseCase =>
        new CreateAccountPaymentBlockUseCase(repository, clock),
      inject: [FRAUD_REPOSITORY, FRAUD_CLOCK],
    },
    {
      provide: EvaluatePaymentVelocityUseCase,
      useFactory: (
        repository: FraudRepositoryPort,
        clock: Clock,
      ): EvaluatePaymentVelocityUseCase =>
        new EvaluatePaymentVelocityUseCase(repository, clock),
      inject: [FRAUD_REPOSITORY, FRAUD_CLOCK],
    },
    {
      provide: FRAUD_PAYMENT_ELIGIBILITY_PORT,
      useExisting: EvaluatePaymentVelocityUseCase,
    },
    DrizzleAccountLimitRepository,
    {
      provide: ReserveAccountLimitUseCase,
      useFactory: (
        accounts: AccountVerificationPort,
        settings: FraudSettingsProvider,
        limits: LimitsProvider,
        repository: DrizzleAccountLimitRepository,
        clock: Clock,
      ): ReserveAccountLimitUseCase =>
        new ReserveAccountLimitUseCase(
          accounts,
          settings,
          limits,
          repository,
          clock,
        ),
      inject: [
        ACCOUNT_VERIFICATION_PORT,
        FRAUD_SETTINGS_PORT,
        LIMITS_PORT,
        DrizzleAccountLimitRepository,
        FRAUD_CLOCK,
      ],
    },
    {
      provide: FRAUD_ACCOUNT_LIMIT_PORT,
      useExisting: ReserveAccountLimitUseCase,
    },
  ],
  exports: [
    FRAUD_PAYMENT_ELIGIBILITY_PORT,
    CheckAccountPaymentBlockUseCase,
    FRAUD_ACCOUNT_LIMIT_PORT,
  ],
})
export class FraudModule {}
