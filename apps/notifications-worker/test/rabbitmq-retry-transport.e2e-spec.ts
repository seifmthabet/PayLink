import type { Envelope, PaymentCompleted } from '@repo/contracts';
import { EXCHANGES, QUEUES } from '@repo/contracts';
import {
  assertNotificationWaitQueue,
  setupRabbitMqTopology,
} from '@repo/messaging';
import { connect, type Channel, type ChannelModel } from 'amqplib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  startRabbitMqTestBroker,
  type StartedRabbitMqTestBroker,
} from './helpers/rabbitmq-testcontainer.js';

async function waitFor<T>(
  probe: () => Promise<T | undefined>,
  description: string,
  timeoutMs = 10_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await probe();
    if (result !== undefined) {
      return result;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 25));
  }
  throw new Error(`Timed out waiting for ${description}`);
}

describe('notification retry wait-queue transport (RabbitMQ)', () => {
  let broker: StartedRabbitMqTestBroker;
  let connection: ChannelModel;
  let channel: Channel;

  beforeAll(async () => {
    broker = await startRabbitMqTestBroker();
    connection = await connect(broker.amqpUrl);
    channel = await connection.createChannel();
    await setupRabbitMqTopology(channel);
  });

  afterAll(async () => {
    try {
      await connection?.close().catch(() => undefined);
    } finally {
      await broker?.stop();
    }
  });

  it('declares durable wait queues with stage TTLs dead-lettering to notification.payment', async () => {
    const delayMs = 120;
    const name = await assertNotificationWaitQueue(channel, 1, delayMs);
    expect(name).toBe(`notification.payment.wait.1.${delayMs}`);

    await expect(
      channel.assertQueue(name, {
        durable: true,
        arguments: {
          'x-message-ttl': delayMs,
          'x-dead-letter-exchange': '',
          'x-dead-letter-routing-key': QUEUES.notification,
        },
      }),
    ).resolves.toMatchObject({ queue: name });
  });

  it('routes durable retry messages through TTL/DLX and preserves body, properties, and headers', async () => {
    const delayMs = 120;
    const name = await assertNotificationWaitQueue(channel, 1, delayMs);
    const envelope: Envelope<PaymentCompleted> = {
      messageId: 'payment-completed:transport-1',
      type: 'payment.completed',
      version: 1,
      occurredAt: '2026-12-18T10:00:00.000Z',
      payload: {
        paymentId: 'transport-1',
        reference: 'PAY-TRANSPORT-1',
        customerId: 'cust-transport-1',
        total: '125.50',
      },
    };
    const body = Buffer.from(JSON.stringify(envelope), 'utf8');

    channel.sendToQueue(name, body, {
      persistent: true,
      contentType: 'application/json',
      contentEncoding: 'utf8',
      messageId: envelope.messageId,
      type: envelope.type,
      headers: {
        'x-notification-retry-count': 1,
        'x-notification-attempt': 2,
        'x-custom-header': 'preserved',
      },
    });

    const delivered = await waitFor(async () => {
      const message = await channel.get(QUEUES.notification, { noAck: false });
      return message ? message : undefined;
    }, 'message to dead-letter from wait queue to notification.payment');

    expect(JSON.parse(delivered.content.toString('utf8'))).toEqual(envelope);
    expect(delivered.properties).toMatchObject({
      contentType: 'application/json',
      messageId: envelope.messageId,
      type: envelope.type,
      headers: {
        'x-notification-retry-count': 1,
        'x-notification-attempt': 2,
        'x-custom-header': 'preserved',
      },
    });
    expect(delivered.properties.headers?.['x-death']).toBeDefined();
    channel.ack(delivered);
  });

  it('keeps notification.payment bound to payment events on the topic exchange', async () => {
    const envelope: Envelope<PaymentCompleted> = {
      messageId: 'payment-completed:binding-1',
      type: 'payment.completed',
      version: 1,
      occurredAt: '2026-12-18T10:00:00.000Z',
      payload: {
        paymentId: 'binding-1',
        reference: 'PAY-BIND-1',
        customerId: 'cust-bind-1',
        total: '10.00',
      },
    };

    channel.publish(
      EXCHANGES.events,
      envelope.type,
      Buffer.from(JSON.stringify(envelope), 'utf8'),
      {
        persistent: true,
        contentType: 'application/json',
        messageId: envelope.messageId,
        type: envelope.type,
      },
    );

    const delivered = await waitFor(async () => {
      const message = await channel.get(QUEUES.notification, { noAck: false });
      return message ? message : undefined;
    }, 'payment event routed to notification.payment');
    expect(JSON.parse(delivered.content.toString('utf8'))).toEqual(envelope);
    channel.ack(delivered);
  });
});
