import type { ConfigService } from '@nestjs/config';
import type { Envelope, PaymentCompleted } from '@repo/contracts';
import type { WaitQueuePublisher } from '@repo/messaging';
import type {
  PaymentNotificationLogger,
  PaymentNotificationRetryDecision,
} from '@repo/notifications';
import { vi } from 'vitest';

import type { NotificationsWorkerConfig } from '../config/worker.config.js';
import { NotificationRetryPublisher } from './notification-retry.publisher.js';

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

function completedEnvelope(paymentId = 'pay-1'): Envelope<PaymentCompleted> {
  return {
    messageId: `payment-completed:${paymentId}`,
    type: 'payment.completed',
    version: 1,
    occurredAt: '2026-12-18T10:00:00.000Z',
    payload: {
      paymentId,
      reference: 'PAY-1',
      customerId: 'cust-1',
      total: '125.50',
    },
  };
}

describe('NotificationRetryPublisher', () => {
  it('publishes a persistent confirmed retry message with the next stage header', async () => {
    const ensureCalls: Array<[number, number]> = [];
    const sendCalls: Array<Parameters<WaitQueuePublisher['sendToQueueWithConfirm']>> = [];
    const queuePublisher: WaitQueuePublisher = {
      ensureNotificationWaitQueue: async (stage, delay) => {
        ensureCalls.push([stage, delay]);
        return `notification.payment.wait.${stage}.${delay}`;
      },
      sendToQueueWithConfirm: async (...args) => {
        sendCalls.push(args);
      },
    };
    const logger = fakeLogger();
    const publisher = new NotificationRetryPublisher(
      queuePublisher,
      logger,
      fakeConfig(),
    );
    const envelope = completedEnvelope();
    const retry: PaymentNotificationRetryDecision = {
      stage: 2,
      delayMs: 300_000,
    };

    await publisher.publish({
      envelope,
      retry,
      headers: {
        'x-source': 'test',
        'x-retry-count': 1,
        'x-last-error': 'old',
        'x-notification-retry-count': 1,
      },
    });

    expect(ensureCalls).toEqual([[2, 300_000]]);
    expect(sendCalls).toHaveLength(1);
    const [queue, content, options] = sendCalls[0]!;
    expect(queue).toBe('notification.payment.wait.2.300000');
    expect(JSON.parse((content as Buffer).toString('utf8'))).toEqual(envelope);
    expect(options).toMatchObject({
      persistent: true,
      contentType: 'application/json',
      messageId: envelope.messageId,
      type: envelope.type,
      headers: {
        'x-source': 'test',
        'x-notification-retry-count': 2,
        'x-notification-attempt': 3,
      },
    });
    expect(options.headers).not.toHaveProperty('x-retry-count');
    expect(options.headers).not.toHaveProperty('x-last-error');
    expect(logger.entries).toContainEqual(
      expect.objectContaining({
        level: 'warn',
        message: 'notification.retry_scheduled',
        context: expect.objectContaining({
          retryStage: 2,
          attemptNumber: 3,
          waitQueue: 'notification.payment.wait.2.300000',
        }),
      }),
    );
  });

  it('logs safe metadata and rethrows when wait-queue publishing fails', async () => {
    const failure = Object.assign(new Error('broker down'), {
      code: 'MESSAGING_PUBLISH_FAILED',
    });
    const queuePublisher: WaitQueuePublisher = {
      ensureNotificationWaitQueue: vi.fn(async (stage, delay) => {
        return `notification.payment.wait.${stage}.${delay}`;
      }),
      sendToQueueWithConfirm: vi.fn(async () => {
        throw failure;
      }),
    };
    const logger = fakeLogger();
    const publisher = new NotificationRetryPublisher(
      queuePublisher,
      logger,
      fakeConfig(),
    );
    const envelope = completedEnvelope('pay-fail');

    await expect(
      publisher.publish({
        envelope,
        retry: { stage: 1, delayMs: 60_000 },
        headers: {},
      }),
    ).rejects.toBe(failure);

    expect(logger.entries).toContainEqual(
      expect.objectContaining({
        level: 'error',
        message: 'notification.retry_publish_failed',
        context: expect.objectContaining({
          messageId: envelope.messageId,
          paymentId: 'pay-fail',
          retryStage: 1,
          errorCode: 'MESSAGING_PUBLISH_FAILED',
        }),
      }),
    );
  });

  it('eagerly declares every configured wait queue and tolerates a disconnected broker', async () => {
    const ensureNotificationWaitQueue = vi.fn(async () => {
      throw new Error('not connected');
    });
    const queuePublisher: WaitQueuePublisher = {
      ensureNotificationWaitQueue,
      sendToQueueWithConfirm: vi.fn(),
    };
    const publisher = new NotificationRetryPublisher(
      queuePublisher,
      fakeLogger(),
      fakeConfig(),
    );

    await expect(publisher.onModuleInit()).resolves.toBeUndefined();
    expect(ensureNotificationWaitQueue.mock.calls).toEqual([
      [1, 60_000],
      [2, 300_000],
      [3, 900_000],
    ]);
  });
});
