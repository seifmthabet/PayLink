import { EXCHANGES, QUEUES } from '@repo/contracts';
import type { Channel } from 'amqplib';

export const DEAD_LETTER_EXCHANGE = 'paylink.dlx';

export const DEAD_LETTER_QUEUES = {
  notification: `${QUEUES.notification}.dlq`,
  requery: `${QUEUES.requery}.dlq`,
  reconciliation: `${QUEUES.reconciliation}.dlq`,
} as const;

export function delayQueueName(queue: string, delayMs: number): string {
  return `${queue}.delay.${delayMs}`;
}

export function retryDelayQueueName(queue: string, delayMs: number): string {
  return `${queue}.retry.delay.${delayMs}`;
}

export function notificationWaitQueueName(
  stage: number,
  delayMs: number,
): string {
  return `${QUEUES.notification}.wait.${stage}.${delayMs}`;
}

/**
 * Declares a dedicated durable TTL wait queue for a notification retry stage.
 * Expired messages dead-letter via the default exchange back to
 * `QUEUES.notification`.
 */
export async function assertNotificationWaitQueue(
  channel: Channel,
  stage: number,
  delayMs: number,
): Promise<string> {
  const name = notificationWaitQueueName(stage, delayMs);
  await channel.assertQueue(name, {
    durable: true,
    arguments: {
      'x-message-ttl': delayMs,
      'x-dead-letter-exchange': '',
      'x-dead-letter-routing-key': QUEUES.notification,
    },
  });
  return name;
}

/**
 * Declares all PayLink exchanges, primary queues, bindings, and dead-letter
 * queues idempotently on the given AMQP channel.
 */
export async function setupRabbitMqTopology(channel: Channel): Promise<void> {
  await channel.assertExchange(EXCHANGES.events, 'topic', { durable: true });
  await channel.assertExchange(EXCHANGES.jobs, 'direct', { durable: true });
  await channel.assertExchange(DEAD_LETTER_EXCHANGE, 'direct', {
    durable: true,
  });

  await channel.assertQueue(DEAD_LETTER_QUEUES.notification, { durable: true });
  await channel.bindQueue(
    DEAD_LETTER_QUEUES.notification,
    DEAD_LETTER_EXCHANGE,
    DEAD_LETTER_QUEUES.notification,
  );

  await channel.assertQueue(DEAD_LETTER_QUEUES.requery, { durable: true });
  await channel.bindQueue(
    DEAD_LETTER_QUEUES.requery,
    DEAD_LETTER_EXCHANGE,
    DEAD_LETTER_QUEUES.requery,
  );

  await channel.assertQueue(DEAD_LETTER_QUEUES.reconciliation, {
    durable: true,
  });
  await channel.bindQueue(
    DEAD_LETTER_QUEUES.reconciliation,
    DEAD_LETTER_EXCHANGE,
    DEAD_LETTER_QUEUES.reconciliation,
  );

  await channel.assertQueue(QUEUES.notification, {
    durable: true,
    arguments: {
      'x-dead-letter-exchange': DEAD_LETTER_EXCHANGE,
      'x-dead-letter-routing-key': DEAD_LETTER_QUEUES.notification,
    },
  });
  await channel.bindQueue(QUEUES.notification, EXCHANGES.events, '#');

  await channel.assertQueue(QUEUES.requery, {
    durable: true,
    arguments: {
      'x-dead-letter-exchange': DEAD_LETTER_EXCHANGE,
      'x-dead-letter-routing-key': DEAD_LETTER_QUEUES.requery,
    },
  });
  await channel.bindQueue(QUEUES.requery, EXCHANGES.jobs, QUEUES.requery);

  await channel.assertQueue(QUEUES.reconciliation, {
    durable: true,
    arguments: {
      'x-dead-letter-exchange': DEAD_LETTER_EXCHANGE,
      'x-dead-letter-routing-key': DEAD_LETTER_QUEUES.reconciliation,
    },
  });
  await channel.bindQueue(
    QUEUES.reconciliation,
    EXCHANGES.jobs,
    QUEUES.reconciliation,
  );
}

/**
 * Declares a per-delay TTL queue whose expired messages dead-letter into
 * `EXCHANGES.jobs` with `queue` as the routing key.
 */
export async function assertDelayQueue(
  channel: Channel,
  queue: string,
  delayMs: number,
): Promise<string> {
  const name = delayQueueName(queue, delayMs);
  await channel.assertQueue(name, {
    durable: true,
    arguments: {
      'x-message-ttl': delayMs,
      'x-dead-letter-exchange': EXCHANGES.jobs,
      'x-dead-letter-routing-key': queue,
    },
  });
  return name;
}

/**
 * Declares a per-delay TTL queue for consumer retries whose expired messages
 * dead-letter via the default AMQP exchange (`''`) directly back to `queue`.
 */
export async function assertRetryDelayQueue(
  channel: Channel,
  queue: string,
  delayMs: number,
): Promise<string> {
  const name = retryDelayQueueName(queue, delayMs);
  await channel.assertQueue(name, {
    durable: true,
    arguments: {
      'x-message-ttl': delayMs,
      'x-dead-letter-exchange': '',
      'x-dead-letter-routing-key': queue,
    },
  });
  return name;
}
