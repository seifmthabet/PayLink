import type { PaymentOutcome, PaymentOutcomeResult } from '@repo/contracts';
import { Money } from '@repo/shared-kernel';

import {
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import type { CatalogQueryPort } from '../../biller-catalog/index.js';
import { normalizeFailureDetails } from '../domain/payment-failure-reason.js';
import type { BillerOutcomeHandler } from './biller-outcome.handler.js';
import type { PaymentQueryPort } from './payment-query.port.js';

/**
 * Canonical inbound callback after the provider adapter has verified and
 * translated the wire payload. Structurally matches the canonical
 * `BillerCallbackEvent` owned by biller-integration without creating a
 * payments -> biller-integration dependency.
 */
export interface BillerCallbackInput {
  readonly billerCode: string;
  readonly reference: string;
  readonly externalReference: string;
  readonly status: 'COMPLETED' | 'FAILED';
  readonly amount: string;
  readonly failureReason?: string;
  readonly failureCode?: string;
}

/**
 * Applies a verified, canonical biller callback to its payment. Biller
 * agnostic: the adapter supplies the biller code and external reference, and
 * the shared outcome handler owns every settlement side effect.
 */
export class ApplyBillerCallbackService {
  constructor(
    private readonly payments: PaymentQueryPort,
    private readonly catalog: CatalogQueryPort,
    private readonly outcomes: Pick<
      BillerOutcomeHandler,
      'applyBillerCallback'
    >,
  ) {}

  async apply(event: BillerCallbackInput): Promise<PaymentOutcomeResult> {
    const payment = await this.payments.findByReference(event.reference, {
      role: 'support',
    });
    if (!payment) {
      throw new EntityNotFoundError(
        'Payment not found.',
        'PAYMENT_NOT_FOUND',
      );
    }

    const biller = await this.catalog.findBillerById(payment.billerId);
    if (!biller || biller.code !== event.billerCode) {
      throw new EntityNotFoundError(
        'Payment not found.',
        'PAYMENT_NOT_FOUND',
      );
    }

    let callbackAmount: Money;
    try {
      callbackAmount = new Money(event.amount, 'EGP');
    } catch {
      throw new DomainValidationError(
        'Callback amount is invalid.',
        'INVALID_CALLBACK_AMOUNT',
      );
    }
    if (!callbackAmount.equals(new Money(payment.amount, 'EGP'))) {
      throw new DomainValidationError(
        'Callback amount does not match the payment.',
        'CALLBACK_AMOUNT_MISMATCH',
      );
    }

    const failure =
      event.status === 'FAILED'
        ? normalizeFailureDetails(event.failureCode)
        : undefined;
    const outcome: PaymentOutcome = {
      paymentId: payment.id,
      reference: payment.reference,
      status: event.status,
      ...(failure === undefined
        ? {}
        : {
            reason: failure.customerMessage,
            failureCode: failure.failureCode,
          }),
      source: 'CALLBACK',
      actorId: 'system:biller-callback',
      metadata: { billerReference: event.externalReference },
    };

    return this.outcomes.applyBillerCallback(outcome, {
      billerCode: event.billerCode,
      externalReference: event.externalReference,
      status: event.status,
      paymentId: payment.id,
    });
  }
}
