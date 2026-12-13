import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  EXCHANGES,
  QUEUES,
  type Envelope,
  type EventPublisher,
  type JobScheduler,
  type PaymentCompleted,
} from '@repo/contracts';
import type { Channel } from 'amqplib';
import { vi } from 'vitest';

const amqpMocks = vi.hoisted(() => {
  const assertExchange = vi.fn().mockResolvedValue({ exchange: '' });
  const assertQueue = vi.fn().mockResolvedValue({ queue: '' });
  const bindQueue = vi.fn().mockResolvedValue({});
  const checkExchange = vi.fn().mockResolvedValue({});
  const publish = vi.fn(
    (
      _exchange: string,
      _routingKey: string,
      _content: Buffer,
      _options: unknown,
      cb?: (err: unknown) => void,
    ) => {
      cb?.(null);
      return true;
    },
  );
  const channelClose = vi.fn().mockResolvedValue(undefined);
  const channelOn = vi.fn();

  const channel = {
    assertExchange,
    assertQueue,
    bindQueue,
    checkExchange,
    publish,
    close: channelClose,
    on: channelOn,
  };

  const createConfirmChannel = vi.fn().mockResolvedValue(channel);
  const connectionClose = vi.fn().mockResolvedValue(undefined);
  const connectionOn = vi.fn();

  const connection = {
    createConfirmChannel,
    close: connectionClose,
    on: connectionOn,
  };

  const connect = vi.fn().mockResolvedValue(connection);

  return {
    connect,
    connection,
    channel,
    assertExchange,
    assertQueue,
    bindQueue,
    checkExchange,
    publish,
    channelClose,
    channelOn,
    createConfirmChannel,
    connectionClose,
    connectionOn,
  };
});

vi.mock('amqplib', () => ({
  connect: amqpMocks.connect,
}));

import {
  DomainValidationError,
  ExternalGatewayError,
} from '../common/errors/domain.error.js';
import { rabbitmqConfig } from '../config/rabbitmq.config.js';
import {
  EVENT_PUBLISHER,
  JOB_SCHEDULER,
  MESSAGING_HEALTH,
  MessagingModule,
  type MessagingHealth,
} from './index.js';
import { InMemoryEventPublisher } from './in-memory-event-publisher.js';
import { InMemoryJobScheduler } from './in-memory-job-scheduler.js';
import { RabbitMqEventPublisher } from './rabbitmq-event-publisher.js';
import { RabbitMqJobScheduler } from './rabbitmq-job-scheduler.js';
import {
  assertDelayQueue,
  DEAD_LETTER_EXCHANGE,
  DEAD_LETTER_QUEUES,
  delayQueueName,
  setupRabbitMqTopology,
} from './rabbitmq.topology.js';

function createPaymentCompletedEnvelope(): Envelope<PaymentCompleted> {
  return {
    messageId: 'msg-1',
    type: 'payment.completed',
    version: 1,
    occurredAt: '2026-12-02T20:00:00.000Z',
    payload: {
      paymentId: 'pay-1',
      reference: 'REF-1',
      customerId: 'cust-1',
      total: '102.50',
    },
  };
}

describe('MessagingModule & Topology', () => {
  const originalRabbitMqUrl = process.env.RABBITMQ_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.RABBITMQ_URL;
  });

  afterEach(() => {
    if (originalRabbitMqUrl === undefined) {
      delete process.env.RABBITMQ_URL;
    } else {
      process.env.RABBITMQ_URL = originalRabbitMqUrl;
    }
  });

  describe('setupRabbitMqTopology', () => {
    it('creates exchanges, queues, DLQs, and bindings', async () => {
      await setupRabbitMqTopology(amqpMocks.channel as unknown as Channel);

      expect(amqpMocks.assertExchange).toHaveBeenCalledWith(
        EXCHANGES.events,
        'topic',
        { durable: true },
      );
      expect(amqpMocks.assertExchange).toHaveBeenCalledWith(
        EXCHANGES.jobs,
        'direct',
        { durable: true },
      );
      expect(amqpMocks.assertExchange).toHaveBeenCalledWith(
        DEAD_LETTER_EXCHANGE,
        'direct',
        { durable: true },
      );

      expect(amqpMocks.assertQueue).toHaveBeenCalledWith(
        DEAD_LETTER_QUEUES.notification,
        { durable: true },
      );
      expect(amqpMocks.assertQueue).toHaveBeenCalledWith(
        DEAD_LETTER_QUEUES.requery,
        { durable: true },
      );
      expect(amqpMocks.assertQueue).toHaveBeenCalledWith(
        DEAD_LETTER_QUEUES.reconciliationRun,
        { durable: true },
      );
      expect(amqpMocks.bindQueue).toHaveBeenCalledWith(
        DEAD_LETTER_QUEUES.notification,
        DEAD_LETTER_EXCHANGE,
        DEAD_LETTER_QUEUES.notification,
      );
      expect(amqpMocks.bindQueue).toHaveBeenCalledWith(
        DEAD_LETTER_QUEUES.requery,
        DEAD_LETTER_EXCHANGE,
        DEAD_LETTER_QUEUES.requery,
      );
      expect(amqpMocks.bindQueue).toHaveBeenCalledWith(
        DEAD_LETTER_QUEUES.reconciliationRun,
        DEAD_LETTER_EXCHANGE,
        DEAD_LETTER_QUEUES.reconciliationRun,
      );

      expect(amqpMocks.assertQueue).toHaveBeenCalledWith(QUEUES.notification, {
        durable: true,
        arguments: {
          'x-dead-letter-exchange': DEAD_LETTER_EXCHANGE,
          'x-dead-letter-routing-key': DEAD_LETTER_QUEUES.notification,
        },
      });
      expect(amqpMocks.bindQueue).toHaveBeenCalledWith(
        QUEUES.notification,
        EXCHANGES.events,
        '#',
      );

      expect(amqpMocks.assertQueue).toHaveBeenCalledWith(QUEUES.requery, {
        durable: true,
        arguments: {
          'x-dead-letter-exchange': DEAD_LETTER_EXCHANGE,
          'x-dead-letter-routing-key': DEAD_LETTER_QUEUES.requery,
        },
      });
      expect(amqpMocks.bindQueue).toHaveBeenCalledWith(
        QUEUES.requery,
        EXCHANGES.jobs,
        QUEUES.requery,
      );

      expect(amqpMocks.assertQueue).toHaveBeenCalledWith(
        QUEUES.reconciliationRun,
        {
          durable: true,
          arguments: {
            'x-dead-letter-exchange': DEAD_LETTER_EXCHANGE,
            'x-dead-letter-routing-key': DEAD_LETTER_QUEUES.reconciliationRun,
          },
        },
      );
      expect(amqpMocks.bindQueue).toHaveBeenCalledWith(
        QUEUES.reconciliationRun,
        EXCHANGES.events,
        QUEUES.reconciliationRun,
      );
    });

    it('declares delay queues with x-message-ttl and dead-letter target', async () => {
      const name = await assertDelayQueue(
        amqpMocks.channel as unknown as Channel,
        QUEUES.requery,
        2000,
      );

      expect(name).toBe(delayQueueName(QUEUES.requery, 2000));
      expect(amqpMocks.assertQueue).toHaveBeenCalledWith(
        'payment.requery.delay.2000',
        {
          durable: true,
          arguments: {
            'x-message-ttl': 2000,
            'x-dead-letter-exchange': EXCHANGES.jobs,
            'x-dead-letter-routing-key': QUEUES.requery,
          },
        },
      );
    });
  });

  describe('In-memory implementations', () => {
    it('uses InMemoryEventPublisher and InMemoryJobScheduler when RABBITMQ_URL is omitted', async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({
            isGlobal: true,
            ignoreEnvFile: true,
            load: [rabbitmqConfig],
          }),
          MessagingModule,
        ],
      }).compile();

      await moduleRef.init();

      const publisher = moduleRef.get<EventPublisher>(EVENT_PUBLISHER);
      const scheduler = moduleRef.get<JobScheduler>(JOB_SCHEDULER);
      const health = moduleRef.get<MessagingHealth>(MESSAGING_HEALTH);

      expect(publisher).toBeInstanceOf(InMemoryEventPublisher);
      expect(scheduler).toBeInstanceOf(InMemoryJobScheduler);
      expect(health.isEnabled()).toBe(false);
      await expect(health.checkHealth()).resolves.toBe('up');
      expect(amqpMocks.connect).not.toHaveBeenCalled();

      const event = createPaymentCompletedEnvelope();
      await publisher.publish(event);
      expect(
        (publisher as InMemoryEventPublisher).getPublishedEvents(),
      ).toEqual([event]);

      await scheduler.schedule(QUEUES.requery, event, {
        delayMs: 2000,
        idempotencyKey: 'job-key-1',
      });
      await scheduler.schedule(QUEUES.requery, event, {
        delayMs: 2000,
        idempotencyKey: 'job-key-1',
      });

      const scheduled = (scheduler as InMemoryJobScheduler).getScheduledJobs(
        QUEUES.requery,
      );
      expect(scheduled).toHaveLength(1);
      expect(scheduled[0]).toMatchObject({
        queue: QUEUES.requery,
        job: event,
        options: { delayMs: 2000, idempotencyKey: 'job-key-1' },
      });

      (publisher as InMemoryEventPublisher).clear();
      (scheduler as InMemoryJobScheduler).clear();
      expect(
        (publisher as InMemoryEventPublisher).getPublishedEvents(),
      ).toHaveLength(0);
      expect(
        (scheduler as InMemoryJobScheduler).getScheduledJobs(),
      ).toHaveLength(0);

      await moduleRef.close();
    });
  });

  describe('RabbitMQ implementations', () => {
    it('connects on startup, sets up topology, publishes events/jobs, checks health, and closes cleanly', async () => {
      process.env.RABBITMQ_URL = 'amqp://paylink:dev@localhost:5672';

      const moduleRef = await Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({
            isGlobal: true,
            ignoreEnvFile: true,
            load: [rabbitmqConfig],
          }),
          MessagingModule,
        ],
      }).compile();

      await moduleRef.init();

      const publisher = moduleRef.get<EventPublisher>(EVENT_PUBLISHER);
      const scheduler = moduleRef.get<JobScheduler>(JOB_SCHEDULER);
      const health = moduleRef.get<MessagingHealth>(MESSAGING_HEALTH);

      expect(publisher).toBeInstanceOf(RabbitMqEventPublisher);
      expect(scheduler).toBeInstanceOf(RabbitMqJobScheduler);
      expect(amqpMocks.connect).toHaveBeenCalledWith(
        'amqp://paylink:dev@localhost:5672',
      );
      expect(amqpMocks.createConfirmChannel).toHaveBeenCalledTimes(1);

      await expect(health.checkHealth()).resolves.toBe('up');
      expect(amqpMocks.checkExchange).toHaveBeenCalledWith(EXCHANGES.events);

      const event = createPaymentCompletedEnvelope();
      await publisher.publish(event);
      expect(amqpMocks.publish).toHaveBeenCalledWith(
        EXCHANGES.events,
        'payment.completed',
        Buffer.from(JSON.stringify(event), 'utf8'),
        {
          persistent: true,
          contentType: 'application/json',
          messageId: 'msg-1',
          type: 'payment.completed',
        },
        expect.any(Function),
      );

      await scheduler.schedule(QUEUES.requery, event, {
        idempotencyKey: 'idem-immediate',
      });
      expect(amqpMocks.publish).toHaveBeenCalledWith(
        EXCHANGES.jobs,
        QUEUES.requery,
        Buffer.from(JSON.stringify(event), 'utf8'),
        {
          persistent: true,
          contentType: 'application/json',
          messageId: 'msg-1',
          type: 'payment.completed',
          headers: { 'x-idempotency-key': 'idem-immediate' },
        },
        expect.any(Function),
      );

      await scheduler.schedule(QUEUES.requery, event, {
        delayMs: 2000,
        idempotencyKey: 'idem-2s',
      });
      expect(amqpMocks.assertQueue).toHaveBeenCalledWith(
        'payment.requery.delay.2000',
        {
          durable: true,
          arguments: {
            'x-message-ttl': 2000,
            'x-dead-letter-exchange': EXCHANGES.jobs,
            'x-dead-letter-routing-key': QUEUES.requery,
          },
        },
      );
      expect(amqpMocks.publish).toHaveBeenCalledWith(
        '',
        'payment.requery.delay.2000',
        Buffer.from(JSON.stringify(event), 'utf8'),
        {
          persistent: true,
          contentType: 'application/json',
          messageId: 'msg-1',
          type: 'payment.completed',
          headers: { 'x-idempotency-key': 'idem-2s' },
        },
        expect.any(Function),
      );

      await expect(
        scheduler.schedule(QUEUES.requery, event, { delayMs: -1 }),
      ).rejects.toBeInstanceOf(DomainValidationError);
      await expect(
        scheduler.schedule(QUEUES.requery, event, { delayMs: -1 }),
      ).rejects.toThrow('delayMs must be a non-negative integer');

      amqpMocks.publish.mockImplementationOnce(
        (_exchange, _routingKey, _content, _options, cb) => {
          cb?.(new Error('nack'));
          return true;
        },
      );
      await expect(publisher.publish(event)).rejects.toBeInstanceOf(
        ExternalGatewayError,
      );

      amqpMocks.checkExchange.mockRejectedValueOnce(
        new Error('channel closed'),
      );
      await expect(health.checkHealth()).resolves.toBe('down');

      await moduleRef.close();
      expect(amqpMocks.channelClose).toHaveBeenCalledTimes(1);
      expect(amqpMocks.connectionClose).toHaveBeenCalledTimes(1);
    });
  });
});
