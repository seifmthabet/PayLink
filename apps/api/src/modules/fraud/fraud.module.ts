import { Module } from '@nestjs/common';
import { SystemClock, type Clock } from '@repo/shared-kernel';

import {
  AUDIT_TRANSACTION_FACTORY,
  AuditModule,
  type AuditTransactionFactory,
} from '../audit/index.js';
import { DATABASE_CONNECTION, type Database } from '../../database/index.js';
import {
  CheckAccountPaymentBlockUseCase,
} from './application/check-account-payment-block.use-case.js';
import {
  CreateAccountPaymentBlockUseCase,
} from './application/create-account-payment-block.use-case.js';
import {
  EvaluatePaymentVelocityUseCase,
} from './application/evaluate-payment-velocity.use-case.js';
import {
  FRAUD_PAYMENT_ELIGIBILITY_PORT,
  FRAUD_REPOSITORY,
  type FraudRepositoryPort,
} from './application/fraud.port.js';
import { DrizzleFraudRepository } from './infrastructure/drizzle-fraud.repository.js';

const FRAUD_CLOCK = Symbol('FRAUD_CLOCK');

@Module({
  imports: [AuditModule],
  providers: [
    { provide: FRAUD_CLOCK, useValue: new SystemClock() },
    {
      provide: DrizzleFraudRepository,
      useFactory: (
        db: Database,
        auditFactory: AuditTransactionFactory,
      ): DrizzleFraudRepository =>
        new DrizzleFraudRepository(db, auditFactory),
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
  ],
  exports: [
    FRAUD_PAYMENT_ELIGIBILITY_PORT,
    CheckAccountPaymentBlockUseCase,
  ],
})
export class FraudModule {}
