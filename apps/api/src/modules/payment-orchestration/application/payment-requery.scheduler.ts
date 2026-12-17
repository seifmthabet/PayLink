import { QUEUES, type Envelope, type JobScheduler } from '@repo/contracts';
import type { Clock } from '@repo/shared-kernel';

import type { BillerOutcomeLogger } from '../../payments/index.js';
import {
  PAYMENT_REQUERY_ATTEMPTS,
  type PaymentRequeryJob,
} from './payment-requery.types.js';

/**
 * Schedules the three post-timeout re-query attempts. Each attempt is written
 * to its own RabbitMQ TTL wait queue by `RabbitMqJobScheduler`; when the TTL
 * expires the message dead-letters back to `payment.requery`.
 */
export class PaymentRequeryScheduler {
  constructor(
    private readonly scheduler: JobScheduler,
    private readonly clock: Clock,
    private readonly delaysMs: readonly number[],
    private readonly logger: BillerOutcomeLogger,
  ) {
    if (delaysMs.length !== PAYMENT_REQUERY_ATTEMPTS) {
      throw new Error(
        `Payment re-query requires exactly ${PAYMENT_REQUERY_ATTEMPTS} delays, got ${delaysMs.length}.`,
      );
    }
  }

  async schedule(payment: {
    readonly id: string;
    readonly reference: string;
  }): Promise<void> {
    const results = await Promise.allSettled(
      this.delaysMs.map((delayMs, index) =>
        this.scheduleAttempt(payment, index + 1, delayMs),
      ),
    );

    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        this.logger.error('payment.requery.schedule_failed', {
          paymentId: payment.id,
          reference: payment.reference,
          attempt: index + 1,
          delayMs: this.delaysMs[index],
          error:
            result.reason instanceof Error
              ? result.reason.message
              : String(result.reason),
        });
      }
    });
  }

  private scheduleAttempt(
    payment: { readonly id: string; readonly reference: string },
    attempt: number,
    delayMs: number,
  ): Promise<void> {
    const envelope: Envelope<PaymentRequeryJob> = {
      messageId: `payment-requery:${payment.id}:${attempt}`,
      type: 'payment.requery',
      version: 1,
      occurredAt: this.clock.now().toISOString(),
      payload: {
        paymentId: payment.id,
        reference: payment.reference,
        attempt,
      },
    };

    return this.scheduler.schedule(QUEUES.requery, envelope, {
      delayMs,
      idempotencyKey: envelope.messageId,
    });
  }
}
