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
import {
  PROCESSED_MESSAGE_STORE,
  type ProcessedMessageStore,
} from '../../outbox/index.js';
import {
  PaymentNotificationService,
  type PaymentNotificationPayload,
} from '../application/payment-notification.service.js';

const STARTUP_RETRY_MS = 1_000;

const paymentNotificationPayloadSchema = z.object({
  paymentId: z.string().trim().min(1),
  reference: z.string().trim().min(1),
  customerId: z.string().trim().min(1),
  total: z.string().trim().min(1),
  reason: z.string().optional(),
  billerReference: z.string().optional(),
});

/**
 * Subscribes to `notification.payment`, consuming payment outcome events
 * published by the outbox relay. RabbitMQ retries transient failures with
 * bounded backoff; the service caps per-channel delivery at three attempts and
 * marks exhausted notifications `undelivered`.
 */
@Injectable()
export class PaymentNotificationConsumer
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(PaymentNotificationConsumer.name);
  private subscription: ConsumerSubscription | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;

  constructor(
    @Inject(MESSAGE_CONSUMER) private readonly consumer: MessageConsumer,
    @Inject(PROCESSED_MESSAGE_STORE)
    private readonly processedMessages: ProcessedMessageStore,
    private readonly notifications: PaymentNotificationService,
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
      this.subscription =
        await this.consumer.consume<PaymentNotificationPayload>(
          {
            queue: QUEUES.notification,
            consumerName: 'payment-notification',
            prefetch: 5,
            payloadSchema: paymentNotificationPayloadSchema,
            deduplicationStore: this.processedMessages,
          },
          async (envelope) => {
            await this.notifications.notify(envelope);
          },
        );
    } catch (error) {
      if (this.stopped) {
        return;
      }
      this.logger.warn(
        `Could not subscribe to ${QUEUES.notification}: ${error instanceof Error ? error.message : String(error)}; retrying`,
      );
      this.retryTimer = setTimeout(() => {
        this.retryTimer = undefined;
        void this.subscribe();
      }, STARTUP_RETRY_MS);
      this.retryTimer.unref?.();
    }
  }
}
