import { Module } from '@nestjs/common';
import { SystemClock, type Clock } from '@repo/shared-kernel';

import { AUDIT_PORT, AuditModule, type AuditPort } from '../audit/index.js';
import {
  BillerCatalogModule,
  CATALOG_INPUT_VALIDATION_PORT,
  type CatalogInputValidationPort,
} from '../biller-catalog/index.js';
import {
  BILLER_ADAPTER_FACTORY,
  BillerIntegrationModule,
  type BillerAdapterFactory,
} from '../biller-integration/index.js';
import { FeeCalculationService, FeesModule } from '../fees/index.js';
import { BillInquiryController } from './api/bill-inquiry.controller.js';
import {
  BILL_INQUIRY_LOGGER,
  BILL_INQUIRY_RATE_LIMITER,
  type BillInquiryLogger,
  type InquiryRateLimiter,
} from './application/bill-inquiry.port.js';
import { BillInquiryService } from './application/bill-inquiry.service.js';
import { InMemoryInquiryRateLimiter } from './infrastructure/in-memory-inquiry-rate-limiter.js';
import { NestBillInquiryLogger } from './infrastructure/nest-bill-inquiry.logger.js';

const BILL_INQUIRY_CLOCK = Symbol('BILL_INQUIRY_CLOCK');

/**
 * Bill inquiry feature (FR-8). It owns the HTTP inquiry use case and composes
 * the catalog validation port, the biller adapter factory and the fee
 * calculator without touching payment, wallet, ledger or outbox state.
 */
@Module({
  imports: [
    AuditModule,
    BillerCatalogModule,
    FeesModule,
    BillerIntegrationModule,
  ],
  controllers: [BillInquiryController],
  providers: [
    {
      provide: BILL_INQUIRY_CLOCK,
      useValue: new SystemClock(),
    },
    {
      provide: BILL_INQUIRY_RATE_LIMITER,
      useFactory: (clock: Clock): InquiryRateLimiter =>
        new InMemoryInquiryRateLimiter(clock),
      inject: [BILL_INQUIRY_CLOCK],
    },
    NestBillInquiryLogger,
    {
      provide: BILL_INQUIRY_LOGGER,
      useExisting: NestBillInquiryLogger,
    },
    {
      provide: BillInquiryService,
      useFactory: (
        catalog: CatalogInputValidationPort,
        adapters: BillerAdapterFactory,
        fees: FeeCalculationService,
        audit: AuditPort,
        rateLimiter: InquiryRateLimiter,
        clock: Clock,
        logger: BillInquiryLogger,
      ): BillInquiryService =>
        new BillInquiryService(
          catalog,
          adapters,
          fees,
          audit,
          rateLimiter,
          clock,
          logger,
        ),
      inject: [
        CATALOG_INPUT_VALIDATION_PORT,
        BILLER_ADAPTER_FACTORY,
        FeeCalculationService,
        AUDIT_PORT,
        BILL_INQUIRY_RATE_LIMITER,
        BILL_INQUIRY_CLOCK,
        BILL_INQUIRY_LOGGER,
      ],
    },
  ],
})
export class BillInquiryModule {}
