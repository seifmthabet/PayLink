import { Module } from '@nestjs/common';
import { SystemClock, type Clock } from '@repo/shared-kernel';

import { DATABASE_CONNECTION, type Database } from '../../database/index.js';
import {
  AUDIT_TRANSACTION_FACTORY,
  AuditModule,
  type AuditTransactionFactory,
} from '../audit/index.js';
import {
  BillerCatalogModule,
  CATALOG_QUERY_PORT,
  type CatalogQueryPort,
} from '../biller-catalog/index.js';
import { FeesAdminController } from './api/fees-admin.controller.js';
import { FeeCalculationService } from './application/fee-calculation.service.js';
import { FeesAdminService } from './application/fees-admin.service.js';
import {
  FEES_TRANSACTION_PORT,
  FEE_POLICY_PORT,
  FEE_PROMOTION_PORT,
  type FeePolicyPort,
  type FeePromotionPort,
  type FeesTransactionPort,
} from './application/fees.port.js';
import { FeeStrategyResolver } from './domain/fee-strategy-resolver.js';
import { DrizzleFeesAdapter } from './infrastructure/drizzle-fees.adapter.js';
import { DrizzleFeesTransaction } from './infrastructure/drizzle-fees.transaction.js';

const FEES_CLOCK = Symbol('FEES_CLOCK');

@Module({
  imports: [AuditModule, BillerCatalogModule],
  controllers: [FeesAdminController],
  providers: [
    { provide: FEES_CLOCK, useValue: new SystemClock() },
    {
      provide: DrizzleFeesAdapter,
      useFactory: (db: Database): DrizzleFeesAdapter =>
        new DrizzleFeesAdapter(db),
      inject: [DATABASE_CONNECTION],
    },
    {
      provide: FEE_POLICY_PORT,
      useExisting: DrizzleFeesAdapter,
    },
    {
      provide: FEE_PROMOTION_PORT,
      useExisting: DrizzleFeesAdapter,
    },
    {
      provide: FEES_TRANSACTION_PORT,
      useFactory: (
        db: Database,
        auditFactory: AuditTransactionFactory,
      ): FeesTransactionPort =>
        new DrizzleFeesTransaction(db, auditFactory),
      inject: [DATABASE_CONNECTION, AUDIT_TRANSACTION_FACTORY],
    },
    {
      provide: FeesAdminService,
      useFactory: (
        transactions: FeesTransactionPort,
        catalog: CatalogQueryPort,
      ): FeesAdminService =>
        new FeesAdminService(transactions, catalog),
      inject: [FEES_TRANSACTION_PORT, CATALOG_QUERY_PORT],
    },
    FeeStrategyResolver,
    {
      provide: FeeCalculationService,
      useFactory: (
        policies: FeePolicyPort,
        promotions: FeePromotionPort,
        resolver: FeeStrategyResolver,
        clock: Clock,
      ): FeeCalculationService =>
        new FeeCalculationService(policies, promotions, resolver, clock),
      inject: [
        FEE_POLICY_PORT,
        FEE_PROMOTION_PORT,
        FeeStrategyResolver,
        FEES_CLOCK,
      ],
    },
  ],
  exports: [FeeCalculationService, FeesAdminService],
})
export class FeesModule {}
