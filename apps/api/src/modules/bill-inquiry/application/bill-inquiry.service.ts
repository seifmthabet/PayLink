import { randomUUID } from 'node:crypto';
import { Money, type Clock } from '@repo/shared-kernel';

import {
  DomainError,
  DomainValidationError,
  EntityNotFoundError,
  ExternalGatewayError,
  RateLimitExceededError,
} from '../../../common/errors/domain.error.js';
import type { AuditPort } from '../../audit/index.js';
import type { CatalogInputValidationPort } from '../../biller-catalog/index.js';
import type { FeeCalculationService } from '../../fees/index.js';
import type { BillerAdapterFactory } from '../../biller-integration/index.js';
import {
  BILL_INQUIRY_TTL_MS,
  type BillInquiryInput,
  type BillInquiryResultView,
} from './bill-inquiry.types.js';
import type {
  BillInquiryLogger,
  InquiryRateLimiter,
} from './bill-inquiry.port.js';

const UNKNOWN_SERVICE_MESSAGE =
  'The selected biller or service is unknown or unavailable.';
const BILLER_UNAVAILABLE_MESSAGE =
  'The biller is temporarily unavailable. Please try again later.';
const FEE_UNAVAILABLE_MESSAGE =
  'Bill inquiry is temporarily unavailable. Please try again later.';

export class BillInquiryService {
  constructor(
    private readonly catalog: CatalogInputValidationPort,
    private readonly adapters: Pick<BillerAdapterFactory, 'forCode'>,
    private readonly fees: FeeCalculationService,
    private readonly audit: AuditPort,
    private readonly rateLimiter: InquiryRateLimiter,
    private readonly clock: Clock,
    private readonly logger: BillInquiryLogger,
  ) {}

  async inquire(
    input: BillInquiryInput,
    actorId: string,
  ): Promise<BillInquiryResultView> {
    const inquiryId = randomUUID();
    const startedAt = this.clock.now().getTime();
    const baseContext = {
      inquiryId,
      actorId,
      billerCode: input.billerCode,
      serviceCode: input.serviceCode,
    };

    try {
      this.rateLimiter.consume(actorId);

      const service = await this.catalog.validateInputsByCode(
        input.billerCode,
        input.serviceCode,
        input.customerInputs,
      );
      const amountMode = service.amountMode;
      const amountDue = await this.resolveAmountDue(input, service);

      const feeQuote = await this.fees.calculate({
        billerId: service.billerId,
        category: service.category,
        amount: amountDue.amount,
      });
      const totalAmount = amountDue.amount.add(feeQuote.effectiveFee).round(2);
      const expiresAt = new Date(
        this.clock.now().getTime() + BILL_INQUIRY_TTL_MS,
      ).toISOString();
      const billerReference = amountDue.billerReference;

      const result: BillInquiryResultView = {
        inquiryId,
        billerCode: service.billerCode,
        serviceCode: service.serviceCode,
        ...(billerReference ? { billerReference } : {}),
        amountMode,
        billAmount: amountDue.amount.toFixed(2),
        serviceFee: feeQuote.effectiveFee.toFixed(2),
        totalAmount: totalAmount.toFixed(2),
        currency: amountDue.amount.currency,
        status: 'success',
        expiresAt,
      };

      await this.recordOutcome(
        {
          action: 'bill.inquiry.completed',
          entityType: 'bill_inquiry',
          entityId: inquiryId,
          actorId,
          actorType: 'USER',
          details: {
            outcome: 'FOUND',
            billerCode: service.billerCode,
            serviceCode: service.serviceCode,
            amountMode,
            currency: result.currency,
            billAmount: result.billAmount,
            serviceFee: result.serviceFee,
            totalAmount: result.totalAmount,
            billerReferenceProvided: billerReference !== undefined,
            promotionApplied: feeQuote.promotionId !== null,
          },
        },
        baseContext,
      );
      this.logger.info('bill_inquiry.completed', {
        ...baseContext,
        outcome: 'FOUND',
        durationMs: Math.max(0, this.clock.now().getTime() - startedAt),
      });

      return result;
    } catch (caught) {
      const error = normalizeInquiryError(
        caught,
        input.billerCode,
        input.serviceCode,
      );

      if (error instanceof RateLimitExceededError) {
        this.logger.warn('bill_inquiry.rate_limited', {
          ...baseContext,
          outcome: 'RATE_LIMITED',
          errorCode: error.code,
        });
        throw error;
      }

      const errorCode = error instanceof DomainError ? error.code : undefined;
      const errorKind = error instanceof DomainError ? error.kind : undefined;
      await this.recordOutcome(
        {
          action: 'bill.inquiry.failed',
          entityType: 'bill_inquiry',
          entityId: inquiryId,
          actorId,
          actorType: 'USER',
          details: {
            outcome: 'FAILED',
            billerCode: input.billerCode,
            serviceCode: input.serviceCode,
            errorCode: errorCode ?? 'INTERNAL_ERROR',
            ...(errorKind ? { errorKind } : {}),
          },
        },
        baseContext,
      );

      if (error instanceof DomainError) {
        this.logger.warn('bill_inquiry.failed', {
          ...baseContext,
          outcome: error.code,
          errorCode: error.code,
          durationMs: Math.max(0, this.clock.now().getTime() - startedAt),
        });
      } else {
        this.logger.error('bill_inquiry.failed_unexpected', {
          ...baseContext,
          outcome: 'INTERNAL_ERROR',
          errorName: error instanceof Error ? error.name : typeof error,
          durationMs: Math.max(0, this.clock.now().getTime() - startedAt),
        });
      }

      throw error;
    }
  }

  /**
   * Open-amount services let the customer choose the amount within the
   * service min/max, so no biller inquiry is needed. Fixed-amount services
   * ask the biller and reject a client-supplied amount.
   */
  private async resolveAmountDue(
    input: BillInquiryInput,
    service: Awaited<ReturnType<CatalogInputValidationPort['validateInputsByCode']>>,
  ): Promise<{ amount: Money; billerReference?: string }> {
    if (service.amountMode === 'open') {
      return { amount: validateOpenAmount(input.amount, service) };
    }

    if (input.amount !== undefined) {
      throw new DomainValidationError(
        'Amount must be omitted when the service uses a fixed amount.',
        'BILL_INQUIRY_AMOUNT_NOT_ALLOWED',
        { field: 'amount' },
      );
    }

    const adapter = this.adapters.forCode(service.billerCode);
    const bill = await adapter.inquire({
      inputs: { ...input.customerInputs },
    });

    if (bill.status === 'NOT_FOUND') {
      throw new EntityNotFoundError(
        'No bill was found for the supplied details.',
        'BILL_INQUIRY_BILL_NOT_FOUND',
      );
    }
    if (bill.status === 'NOT_SUPPORTED') {
      throw new DomainValidationError(
        'This biller does not support bill inquiry.',
        'BILL_INQUIRY_NOT_SUPPORTED',
      );
    }
    if (bill.status === 'UNAVAILABLE') {
      throw new ExternalGatewayError(
        BILLER_UNAVAILABLE_MESSAGE,
        'BILL_INQUIRY_BILLER_UNAVAILABLE',
      );
    }

    const billerReference = bill.billRef?.trim();
    return {
      amount: bill.amountDue,
      ...(billerReference ? { billerReference } : {}),
    };
  }

  private async recordOutcome(
    event: Parameters<AuditPort['record']>[0],
    context: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.audit.record(event);
    } catch (error) {
      this.logger.error('bill_inquiry.audit_failed', {
        ...context,
        action: event.action,
        errorName: error instanceof Error ? error.name : typeof error,
      });
    }
  }
}

function validateOpenAmount(
  rawAmount: string | undefined,
  service: { minAmount: string; maxAmount: string },
): Money {
  if (rawAmount === undefined || rawAmount.trim() === '') {
    throw new DomainValidationError(
      'An amount is required for this service.',
      'BILL_INQUIRY_AMOUNT_REQUIRED',
      { field: 'amount' },
    );
  }

  let amount: Money;
  try {
    amount = new Money(rawAmount.trim(), 'EGP');
  } catch {
    throw new DomainValidationError(
      'Enter a positive amount with at most two decimal places.',
      'BILL_INQUIRY_AMOUNT_INVALID',
      { field: 'amount' },
    );
  }

  if (
    amount.isZero() ||
    amount.isNegative() ||
    !amount.equals(amount.round(2))
  ) {
    throw new DomainValidationError(
      'Enter a positive amount with at most two decimal places.',
      'BILL_INQUIRY_AMOUNT_INVALID',
      { field: 'amount' },
    );
  }

  const minimum = new Money(service.minAmount, 'EGP');
  const maximum = new Money(service.maxAmount, 'EGP');
  if (amount.isLessThan(minimum) || amount.isGreaterThan(maximum)) {
    throw new DomainValidationError(
      'This amount is outside the allowed range for this service.',
      'BILL_INQUIRY_AMOUNT_OUT_OF_RANGE',
      {
        field: 'amount',
        minAmount: service.minAmount,
        maxAmount: service.maxAmount,
      },
    );
  }

  return amount.round(2);
}

function normalizeInquiryError(
  error: unknown,
  billerCode: string,
  serviceCode: string,
): unknown {
  if (
    error instanceof EntityNotFoundError &&
    error.code === 'CATALOG_SERVICE_NOT_FOUND'
  ) {
    return new EntityNotFoundError(
      UNKNOWN_SERVICE_MESSAGE,
      'BILL_INQUIRY_SERVICE_UNAVAILABLE',
      { billerCode, serviceCode },
    );
  }

  if (
    error instanceof ExternalGatewayError &&
    error.code === 'BILLER_ADAPTER_NOT_REGISTERED'
  ) {
    return new ExternalGatewayError(
      BILLER_UNAVAILABLE_MESSAGE,
      'BILL_INQUIRY_BILLER_UNAVAILABLE',
    );
  }

  if (
    error instanceof EntityNotFoundError &&
    error.code === 'FEE_POLICY_NOT_FOUND'
  ) {
    return new ExternalGatewayError(
      FEE_UNAVAILABLE_MESSAGE,
      'BILL_INQUIRY_FEE_UNAVAILABLE',
    );
  }

  return error;
}
