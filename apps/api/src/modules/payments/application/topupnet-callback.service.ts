import type { PaymentOutcomeResult } from '@repo/contracts';
import { Money } from '@repo/shared-kernel';

import {
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import { type CatalogQueryPort } from '../../biller-catalog/index.js';
import type { PaymentQueryPort } from './payment-query.port.js';
import { BillerOutcomeHandler } from './biller-outcome.handler.js';

export interface TopUpNetCallback {
  readonly event: 'topup.completed';
  readonly topup_id: string;
  readonly reference: string;
  readonly status: 'SUCCESS' | 'FAILED';
  readonly amount: string;
  readonly timestamp: string;
  readonly failure_code?: string;
}

/**
 * Resolves a signed TopUpNet callback to its payment and hands the outcome to
 * the shared transactional payment handler.
 */
export class TopUpNetCallbackService {
  constructor(
    private readonly payments: PaymentQueryPort,
    private readonly catalog: CatalogQueryPort,
    private readonly outcomes: Pick<
      BillerOutcomeHandler,
      'applyBillerCallback'
    >,
  ) {}

  async handle(callback: TopUpNetCallback): Promise<PaymentOutcomeResult> {
    const payment = await this.payments.findByReference(callback.reference, {
      role: 'support',
    });
    if (!payment) {
      throw new EntityNotFoundError(
        'TopUpNet payment not found.',
        'PAYMENT_NOT_FOUND',
      );
    }

    const biller = await this.catalog.findBillerById(payment.billerId);
    if (biller?.code !== 'TOPUPNET') {
      throw new EntityNotFoundError(
        'TopUpNet payment not found.',
        'PAYMENT_NOT_FOUND',
      );
    }

    let callbackAmount: Money;
    try {
      callbackAmount = new Money(callback.amount, 'EGP');
    } catch {
      throw new DomainValidationError(
        'TopUpNet callback amount is invalid.',
        'INVALID_TOPUPNET_CALLBACK',
      );
    }
    if (!callbackAmount.equals(new Money(payment.amount, 'EGP'))) {
      throw new DomainValidationError(
        'TopUpNet callback amount does not match the payment.',
        'TOPUPNET_CALLBACK_AMOUNT_MISMATCH',
      );
    }

    return this.outcomes.applyBillerCallback(
      {
        paymentId: payment.id,
        reference: payment.reference,
        status: callback.status === 'SUCCESS' ? 'COMPLETED' : 'FAILED',
        ...(callback.status === 'FAILED'
          ? {
              reason:
                callback.failure_code === 'OPERATOR_REJECTED'
                  ? 'TopUpNet rejected the top-up'
                  : 'TopUpNet could not complete the top-up',
            }
          : {}),
        source: 'CALLBACK',
        actorId: 'system:topupnet-callback',
        metadata: { billerReference: callback.topup_id },
      },
      {
        billerCode: 'TOPUPNET',
        externalReference: callback.topup_id,
        status: callback.status,
        paymentId: payment.id,
      },
    );
  }
}
