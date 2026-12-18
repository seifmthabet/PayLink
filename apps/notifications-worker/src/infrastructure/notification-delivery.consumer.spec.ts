import type { ConfigService } from '@nestjs/config';
import type { Envelope, PaymentCompleted } from '@repo/contracts';
import type {
  ConsumeOptions,
  ConsumedMessageContext,
  ConsumerSubscription,
  MessageConsumer,
  MessageHandler,
} from '@repo/messaging';
import {
  parseNotificationRetryCount,
  type NotificationDeliveryServicePort,
  type PaymentNotificationDeliveryOutcome,
  type PaymentNotificationLogger,
  type PaymentNotificationPayload,
} from '@repo/notifications';
import { DomainValidationError } from '@repo/shared-kernel';
import { vi } from 'vitest';

import type { NotificationsWorkerConfig } from '../config/worker.config.js';
import { NotificationDeliveryConsumer } from './notification-delivery.consumer.js';
import type {
  NotificationRetryPublisher,
  PublishNotificationRetryInput,
} from './notification-retry.publisher.js';

function fakeConfig(
  config: NotificationsWorkerConfig = {
    port: 3001,
    prefetch: 5,
    maxRetries: 3,
    retryDelaysMs: [60_000, 300_000, 900_000],
  },
): ConfigService {
  return {
    get: (key: string) => (key === 'notificationsWorker' ? config : undefined),
  } as unknown as ConfigService;
}

function fakeLogger(): PaymentNotificationLogger & {
  entries: Array<{
    level: 'info' | 'warn' | 'error';
    message: string;
    context: Record<string, unknown>;
  }>;
} {
  const entries: Array<{
    level: 'info' | 'warn' | 'error';
    message: string;
    context: Record<string, unknown>;
  }> = [];
  return {
    entries,
    info: (message, context) => entries.push({ level: 'info', message, context }),
    warn: (message, context) => entries.push({ level: 'warn', message, context }),
    error: (message, context) => entries.push({ level: 'error', message, context }),
  };
}

function envelope(): Envelope<PaymentCompleted> {
  return {
    messageId: 'payment-completed:pay-1',
    type: 'payment.completed',
    version: 1,
    occurredAt: '2026-12-18T10:00:00.000Z',
    payload: {
      paymentId: 'pay-1',
      reference: 'PAY-1',
      customerId: 'cust-1',
      total: '125.50',
    },
  };
}

function context(headers: Record<string, unknown> = {}): ConsumedMessageContext {
  return { consumerName: 'notifications-worker', attempt: 0, headers };
}

function setup(options: {
  deliver?: (input: {
    envelope: Envelope<PaymentNotificationPayload>;
    retryCount: number;
  }) => Promise<PaymentNotificationDeliveryOutcome>;
} = {}) {
  let capturedOptions: ConsumeOptions<PaymentNotificationPayload> | undefined;
  let handler:
    | MessageHandler<PaymentNotificationPayload>
    | undefined;
  const subscription: ConsumerSubscription = { cancel: vi.fn(async () => undefined) };
  const consumer: MessageConsumer = {
    consume: vi.fn(async (opts, callback) => {
      capturedOptions = opts as ConsumeOptions<PaymentNotificationPayload>;
      handler = callback as MessageHandler<PaymentNotificationPayload>;
      return subscription;
    }),
  };
  const deliveryService: NotificationDeliveryServicePort = {
    deliver: vi.fn(async (deliveredEnvelope, deliveryOptions) => {
      if (options.deliver) {
        return options.deliver({
          envelope: deliveredEnvelope,
          retryCount: deliveryOptions?.retryCount ?? 0,
        });
      }
      return { retry: { stage: 1, delayMs: 60_000 } };
    }),
  };
  const publish = vi.fn(
    async (_input: PublishNotificationRetryInput) => undefined,
  );
  const retryPublisher = {
    publish,
  } as unknown as NotificationRetryPublisher;
  const logger = fakeLogger();
  const instance = new NotificationDeliveryConsumer(
    consumer,
    deliveryService,
    retryPublisher,
    logger,
    fakeConfig(),
  );
  return {
    instance,
    consumer,
    subscription,
    deliveryService,
    publish,
    logger,
    getOptions: () => capturedOptions,
    getHandler: () => handler,
  };
}

describe('NotificationDeliveryConsumer', () => {
  it('subscribes as the sole notifications-worker consumer and publishes retries after delivery', async () => {
    const ctx = setup();
    await ctx.instance.onModuleInit();

    expect(ctx.consumer.consume).toHaveBeenCalledTimes(1);
    expect(ctx.getOptions()).toMatchObject({
      queue: 'notification.payment',
      consumerName: 'notifications-worker',
      prefetch: 5,
    });
    expect(ctx.getOptions()?.deduplicationStore).toBeUndefined();
    expect(ctx.getOptions()?.onSubscriptionClosed).toEqual(expect.any(Function));
    expect(ctx.getOptions()?.payloadSchema?.safeParse({
      paymentId: 'pay-1',
      reference: 'PAY-1',
      customerId: 'cust-1',
      total: '125.50',
    }).success).toBe(true);
    expect(ctx.logger.entries).toContainEqual(
      expect.objectContaining({
        level: 'info',
        message: 'notification.consumer.connected',
        context: expect.objectContaining({
          queue: 'notification.payment',
          consumerName: 'notifications-worker',
          prefetch: 5,
        }),
      }),
    );

    await ctx.getHandler()!(envelope(), context({ 'x-notification-retry-count': 2 }));

    expect(ctx.deliveryService.deliver).toHaveBeenCalledWith(envelope(), {
      retryCount: 2,
    });
    expect(ctx.publish).toHaveBeenCalledWith({
      envelope: envelope(),
      retry: { stage: 1, delayMs: 60_000 },
      headers: { 'x-notification-retry-count': 2 },
    });
    expect(ctx.logger.entries).toContainEqual(
      expect.objectContaining({
        level: 'info',
        message: 'notification.message_received',
        context: expect.objectContaining({
          messageId: 'payment-completed:pay-1',
          paymentId: 'pay-1',
          attemptHeader: 2,
        }),
      }),
    );
  });

  it('does not publish a wait message when delivery completes without a retry', async () => {
    const ctx = setup({ deliver: async () => ({}) });
    await ctx.instance.onModuleInit();

    await ctx.getHandler()!(envelope(), context());

    expect(ctx.deliveryService.deliver).toHaveBeenCalledWith(envelope(), {
      retryCount: 0,
    });
    expect(ctx.publish).not.toHaveBeenCalled();
  });

  it('rejects invalid retry headers before calling the delivery service', async () => {
    const ctx = setup();
    await ctx.instance.onModuleInit();

    await expect(
      ctx.getHandler()!(envelope(), context({ 'x-notification-retry-count': 4 })),
    ).rejects.toBeInstanceOf(DomainValidationError);

    expect(ctx.deliveryService.deliver).not.toHaveBeenCalled();
    expect(ctx.publish).not.toHaveBeenCalled();
    expect(ctx.logger.entries).toContainEqual(
      expect.objectContaining({
        level: 'warn',
        message: 'notification.invalid_message',
        context: expect.objectContaining({
          messageId: 'payment-completed:pay-1',
          reason: 'INVALID_NOTIFICATION_RETRY_COUNT',
        }),
      }),
    );
  });

  it('logs and rethrows persistence errors without publishing retries', async () => {
    const failure = new Error('database unavailable');
    const ctx = setup({
      deliver: async () => {
        throw failure;
      },
    });
    await ctx.instance.onModuleInit();

    await expect(ctx.getHandler()!(envelope(), context())).rejects.toBe(failure);
    expect(ctx.publish).not.toHaveBeenCalled();
    expect(ctx.logger.entries).toContainEqual(
      expect.objectContaining({
        level: 'error',
        message: 'notification.persistence_failed',
        context: expect.objectContaining({
          messageId: 'payment-completed:pay-1',
          operation: 'deliver',
        }),
      }),
    );
  });

  it('retries failed startup subscriptions and resubscribes when the channel closes', async () => {
    vi.useFakeTimers();
    try {
      let attempts = 0;
      const cancel = vi.fn(async () => undefined);
      const consumer: MessageConsumer = {
        consume: vi.fn(async () => {
          attempts += 1;
          if (attempts === 1) {
            throw new Error('RabbitMQ not ready');
          }
          return { cancel };
        }),
      };
      const logger = fakeLogger();
      const instance = new NotificationDeliveryConsumer(
        consumer,
        { deliver: vi.fn() },
        { publish: vi.fn() } as unknown as NotificationRetryPublisher,
        logger,
        fakeConfig(),
      );

      await instance.onModuleInit();
      expect(consumer.consume).toHaveBeenCalledTimes(1);
      expect(logger.entries).toContainEqual(
        expect.objectContaining({ message: 'notification.consumer.subscribe_failed' }),
      );

      await vi.advanceTimersByTimeAsync(1_000);
      expect(consumer.consume).toHaveBeenCalledTimes(2);
      expect(logger.entries).toContainEqual(
        expect.objectContaining({ message: 'notification.consumer.connected' }),
      );

      const options = vi.mocked(consumer.consume).mock.calls[1]![0];
      options.onSubscriptionClosed?.();
      expect(logger.entries).toContainEqual(
        expect.objectContaining({ message: 'notification.consumer.subscription_lost' }),
      );
      await vi.advanceTimersByTimeAsync(1_000);
      expect(consumer.consume).toHaveBeenCalledTimes(3);
      expect(logger.entries).toContainEqual(
        expect.objectContaining({ message: 'notification.consumer.reconnected' }),
      );

      await instance.onApplicationShutdown();
      expect(cancel).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('handles shutdown idempotently and prevents resubscription after stopping', async () => {
    const ctx = setup();
    await ctx.instance.onModuleInit();
    await ctx.instance.onApplicationShutdown();
    await ctx.instance.onApplicationShutdown();
    expect(ctx.subscription.cancel).toHaveBeenCalledTimes(1);

    const options = ctx.getOptions()!;
    options.onSubscriptionClosed?.();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(ctx.consumer.consume).toHaveBeenCalledTimes(1);
  });

  it('parses valid retry headers across the supported range', () => {
    expect(parseNotificationRetryCount(undefined, 3)).toBe(0);
    expect(parseNotificationRetryCount({}, 3)).toBe(0);
    expect(
      parseNotificationRetryCount({ 'x-notification-retry-count': '3' }, 3),
    ).toBe(3);
    expect(() =>
      parseNotificationRetryCount({ 'x-notification-retry-count': '-1' }, 3),
    ).toThrow(DomainValidationError);
  });
});
