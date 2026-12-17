import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { QUEUES } from '@repo/contracts';
import { z } from 'zod';

import {
  MESSAGE_CONSUMER,
  type ConsumerSubscription,
  type MessageConsumer,
} from '../../../messaging/index.js';
import { PaymentRequeryService } from '../application/payment-requery.service.js';
import {
  PAYMENT_REQUERY_ATTEMPTS,
  type PaymentRequeryJob,
} from '../application/payment-requery.types.js';

const STARTUP_RETRY_MS = 1_000;

const paymentRequeryPayloadSchema = z.object({
  paymentId: z.string().trim().min(1),
  reference: z.string().trim().min(1),
  attempt: z
    .number()
    .int()
    .min(1)
    .max(PAYMENT_REQUERY_ATTEMPTS),
});

/**
 * Subscribes the re-query worker to the main `payment.requery` queue. The
 * three TTL wait queues dead-letter into that same queue, so this one consumer
 * handles every attempt.
 */
@Injectable()
export class PaymentRequeryConsumer
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(PaymentRequeryConsumer.name);
  private subscription: ConsumerSubscription | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;

  constructor(
    @Inject(MESSAGE_CONSUMER) private readonly consumer: MessageConsumer,
    private readonly requery: PaymentRequeryService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.subscribe();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
    }
    await this.subscription?.cancel();
  }

  private async subscribe(): Promise<void> {
    if (this.stopped || this.subscription) {
      return;
    }

    try {
      this.subscription = await this.consumer.consume<PaymentRequeryJob>(
        {
          queue: QUEUES.requery,
          consumerName: 'payment-requery',
          prefetch: 1,
          payloadSchema: paymentRequeryPayloadSchema,
        },
        async (envelope) => {
          await this.requery.requery(envelope.payload);
        },
      );
    } catch (error) {
      if (this.stopped) {
        return;
      }
      this.logger.warn(
        `Could not subscribe to ${QUEUES.requery}: ${error instanceof Error ? error.message : String(error)}; retrying`,
      );
      this.retryTimer = setTimeout(() => {
        this.retryTimer = undefined;
        void this.subscribe();
      }, STARTUP_RETRY_MS);
      this.retryTimer.unref?.();
    }
  }
}
