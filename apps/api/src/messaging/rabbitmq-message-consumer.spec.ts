import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { QUEUES, type Envelope, type PaymentCompleted } from '@repo/contracts';
import type { ConsumeMessage } from 'amqplib';
import { vi } from 'vitest';

const amqpMocks = vi.hoisted(() => {
  type ConsumeCallback = (msg: ConsumeMessage | null) => void | Promise<void>;

  const state: {
    consumeHandler?: ConsumeCallback;
  } = {};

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
  const publisherChannelClose = vi.fn().mockResolvedValue(undefined);
  const publisherChannelOn = vi.fn();

  const publisherChannel = {
    assertExchange,
    assertQueue,
    bindQueue,
    checkExchange,
    publish,
    close: publisherChannelClose,
    on: publisherChannelOn,
  };

  const prefetch = vi.fn().mockResolvedValue(undefined);
  const consume = vi.fn(
    async (_queue: string, onMessage: ConsumeCallback) => {
      state.consumeHandler = onMessage;
      return { consumerTag: 'ctag-1' };
    },
  );
  const cancel = vi.fn().mockResolvedValue({});
  const ack = vi.fn();
  const nack = vi.fn();
  const consumerChannelClose = vi.fn().mockResolvedValue(undefined);
  const consumerChannelOn = vi.fn();

  const consumerChannel = {
    assertQueue,
    prefetch,
    consume,
    cancel,
    ack,
    nack,
    close: consumerChannelClose,
    on: consumerChannelOn,
  };

  const createConfirmChannel = vi.fn().mockResolvedValue(publisherChannel);
  const createChannel = vi.fn().mockResolvedValue(consumerChannel);
  const connectionClose = vi.fn().mockResolvedValue(undefined);
  const connectionOn = vi.fn();

  const connection = {
    createConfirmChannel,
    createChannel,
    close: connectionClose,
    on: connectionOn,
  };

  const connect = vi.fn().mockResolvedValue(connection);

  return {
    state,
    connect,
    connection,
    publisherChannel,
    consumerChannel,
    assertExchange,
    assertQueue,
    bindQueue,
    checkExchange,
    publish,
    prefetch,
    consume,
    cancel,
    ack,
    nack,
    createConfirmChannel,
    createChannel,
    publisherChannelClose,
    consumerChannelClose,
    connectionClose,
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
  MESSAGE_CONSUMER,
  MessagingModule,
  UnrecoverableMessageError,
  type MessageConsumer,
  type MessageDeduplicationStore,
} from './index.js';
import { InMemoryMessageConsumer } from './in-memory-message-consumer.js';
import { RabbitMqMessageConsumer } from './rabbitmq-message-consumer.js';
import { retryDelayQueueName } from './rabbitmq.topology.js';

function createSampleEnvelope(
  overrides: Partial<Envelope<PaymentCompleted>> = {},
): Envelope<PaymentCompleted> {
  return {
    messageId: 'evt-1',
    type: 'payment.completed',
    version: 1,
    occurredAt: '2026-12-08T18:00:00.000Z',
    payload: {
      paymentId: 'pay-1',
      reference: 'REF-1',
      customerId: 'cust-1',
      total: '100.00',
    },
    ...overrides,
  };
}

function buildAmqpMessage(
  body: unknown,
  headers: Record<string, unknown> = {},
): ConsumeMessage {
  const content = Buffer.isBuffer(body)
    ? body
    : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');

  return {
    content,
    fields: {
      deliveryTag: 1,
      redelivered: false,
      exchange: 'paylink.events',
      routingKey: 'payment.completed',
    },
    properties: {
      contentType: 'application/json',
      contentEncoding: undefined,
      headers,
      deliveryMode: 2,
      priority: undefined,
      correlationId: undefined,
      replyTo: undefined,
      expiration: undefined,
      messageId: undefined,
      timestamp: undefined,
      type: undefined,
      userId: undefined,
      appId: undefined,
      clusterId: undefined,
    },
  } as ConsumeMessage;
}

describe('RabbitMqMessageConsumer', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    amqpMocks.state.consumeHandler = undefined;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('uses InMemoryMessageConsumer when RABBITMQ_URL is omitted', async () => {
    delete process.env.RABBITMQ_URL;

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

    const consumer = moduleRef.get<MessageConsumer>(MESSAGE_CONSUMER);
    expect(consumer).toBeInstanceOf(InMemoryMessageConsumer);

    const handle = await consumer.consume(
      {
        queue: QUEUES.notification,
        consumerName: 'notification-consumer',
      },
      async () => undefined,
    );
    await handle.cancel();
    await moduleRef.close();
  });

  it('creates a dedicated consumer channel separate from publisher channel, sets prefetch, and uses noAck=false', async () => {
    process.env.RABBITMQ_URL = 'amqp://paylink:dev@localhost:5672';
    process.env.RABBITMQ_PREFETCH = '5';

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

    const consumer = moduleRef.get<MessageConsumer>(MESSAGE_CONSUMER);
    expect(consumer).toBeInstanceOf(RabbitMqMessageConsumer);

    const subscription = await consumer.consume(
      {
        queue: QUEUES.notification,
        consumerName: 'notification-consumer',
      },
      async () => undefined,
    );

    expect(amqpMocks.createConfirmChannel).toHaveBeenCalledTimes(1);
    expect(amqpMocks.createChannel).toHaveBeenCalledTimes(1);
    expect(amqpMocks.prefetch).toHaveBeenCalledWith(5);
    expect(amqpMocks.consume).toHaveBeenCalledWith(
      QUEUES.notification,
      expect.any(Function),
      { noAck: false },
    );

    await subscription.cancel();
    expect(amqpMocks.cancel).toHaveBeenCalledWith('ctag-1');
    await moduleRef.close();
    expect(amqpMocks.consumerChannelClose).toHaveBeenCalledTimes(1);
  });

  it('processes valid messages atomically with deduplicationStore and acks only after DB commit', async () => {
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

    const consumer = moduleRef.get<MessageConsumer>(MESSAGE_CONSUMER);
    const events: string[] = [];
    const fakeTx = { txId: 'tx-1' };
    const deduplicationStore: MessageDeduplicationStore = {
      processOnce: vi.fn(async (_input, work) => {
        events.push('tx:begin');
        const result = await work(fakeTx);
        events.push('tx:commit');
        return { status: 'processed' as const, result };
      }),
    };

    const handler = vi.fn(async (_envelope, ctx) => {
      expect(ctx.transaction).toBe(fakeTx);
      events.push('handler');
    });

    amqpMocks.ack.mockImplementation(() => {
      events.push('amqp:ack');
    });

    await consumer.consume(
      {
        queue: QUEUES.notification,
        consumerName: 'notification-consumer',
        deduplicationStore,
      },
      handler,
    );

    const msg = buildAmqpMessage(createSampleEnvelope());
    await amqpMocks.state.consumeHandler!(msg);

    expect(events).toEqual(['tx:begin', 'handler', 'tx:commit', 'amqp:ack']);
    expect(amqpMocks.nack).not.toHaveBeenCalled();

    await moduleRef.close();
  });

  it('acks duplicate messages without executing business logic', async () => {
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

    const consumer = moduleRef.get<MessageConsumer>(MESSAGE_CONSUMER);
    const deduplicationStore: MessageDeduplicationStore = {
      processOnce: vi.fn().mockResolvedValue({ status: 'duplicate' }),
    };
    const handler = vi.fn();

    await consumer.consume(
      {
        queue: QUEUES.notification,
        consumerName: 'notification-consumer',
        deduplicationStore,
      },
      handler,
    );

    const msg = buildAmqpMessage(createSampleEnvelope());
    await amqpMocks.state.consumeHandler!(msg);

    expect(handler).not.toHaveBeenCalled();
    expect(amqpMocks.ack).toHaveBeenCalledWith(msg);
    expect(amqpMocks.nack).not.toHaveBeenCalled();

    await moduleRef.close();
  });

  it('nacks malformed or invalid envelopes with requeue=false so they route to DLQ', async () => {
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

    const consumer = moduleRef.get<MessageConsumer>(MESSAGE_CONSUMER);
    const handler = vi.fn();

    await consumer.consume(
      {
        queue: QUEUES.notification,
        consumerName: 'notification-consumer',
      },
      handler,
    );

    const malformed = buildAmqpMessage('not-json{{{');
    const missingFields = buildAmqpMessage({ type: 'payment.completed' });

    await amqpMocks.state.consumeHandler!(malformed);
    await amqpMocks.state.consumeHandler!(missingFields);

    expect(handler).not.toHaveBeenCalled();
    expect(amqpMocks.nack).toHaveBeenNthCalledWith(1, malformed, false, false);
    expect(amqpMocks.nack).toHaveBeenNthCalledWith(
      2,
      missingFields,
      false,
      false,
    );
    expect(amqpMocks.ack).not.toHaveBeenCalled();

    await moduleRef.close();
  });

  it('nacks unrecoverable errors immediately with requeue=false without retrying', async () => {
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

    const consumer = moduleRef.get<MessageConsumer>(MESSAGE_CONSUMER);

    await consumer.consume(
      {
        queue: QUEUES.requery,
        consumerName: 'requery-consumer',
        maxRetries: 3,
      },
      async () => {
        throw new UnrecoverableMessageError('Unsupported payment state');
      },
    );

    const msg1 = buildAmqpMessage(createSampleEnvelope({ messageId: 'evt-u1' }));
    await amqpMocks.state.consumeHandler!(msg1);

    expect(amqpMocks.nack).toHaveBeenCalledWith(msg1, false, false);
    expect(amqpMocks.publish).not.toHaveBeenCalled();
    expect(amqpMocks.ack).not.toHaveBeenCalled();

    // DomainValidationError is also treated as unrecoverable poison input.
    const consumer2Handler = vi.fn(async () => {
      throw new DomainValidationError('Invalid payload field');
    });
    await consumer.consume(
      {
        queue: QUEUES.notification,
        consumerName: 'notification-consumer-2',
        maxRetries: 3,
      },
      consumer2Handler,
    );
    const msg2 = buildAmqpMessage(createSampleEnvelope({ messageId: 'evt-u2' }));
    await amqpMocks.state.consumeHandler!(msg2);
    expect(amqpMocks.nack).toHaveBeenCalledWith(msg2, false, false);

    await moduleRef.close();
  });

  it('schedules bounded delayed retries on transient failure and routes to DLQ once retries are exhausted', async () => {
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

    const consumer = moduleRef.get<MessageConsumer>(MESSAGE_CONSUMER);

    await consumer.consume(
      {
        queue: QUEUES.requery,
        consumerName: 'requery-consumer',
        maxRetries: 2,
        retryDelayMs: 500,
        maxRetryDelayMs: 2000,
      },
      async () => {
        throw new ExternalGatewayError('Temporary gateway timeout');
      },
    );

    // Attempt 0 (first delivery): retryDelay = 500ms, publish x-retry-count: 1, then ack original
    const firstMsg = buildAmqpMessage(createSampleEnvelope({ messageId: 'evt-r1' }));
    await amqpMocks.state.consumeHandler!(firstMsg);

    const expectedDelayQueue1 = retryDelayQueueName(QUEUES.requery, 500);
    expect(amqpMocks.assertQueue).toHaveBeenCalledWith(expectedDelayQueue1, {
      durable: true,
      arguments: {
        'x-message-ttl': 500,
        'x-dead-letter-exchange': '',
        'x-dead-letter-routing-key': QUEUES.requery,
      },
    });
    expect(amqpMocks.publish).toHaveBeenCalledWith(
      '',
      expectedDelayQueue1,
      firstMsg.content,
      expect.objectContaining({
        persistent: true,
        headers: expect.objectContaining({ 'x-retry-count': 1 }),
      }),
      expect.any(Function),
    );
    expect(amqpMocks.ack).toHaveBeenCalledWith(firstMsg);
    expect(amqpMocks.nack).not.toHaveBeenCalled();

    // Attempt 2 (retries exhausted): must nack(..., false, false) to route to DLQ
    const exhaustedMsg = buildAmqpMessage(
      createSampleEnvelope({ messageId: 'evt-r1' }),
      { 'x-retry-count': 2 },
    );
    await amqpMocks.state.consumeHandler!(exhaustedMsg);

    expect(amqpMocks.nack).toHaveBeenCalledWith(exhaustedMsg, false, false);
    expect(amqpMocks.publish).toHaveBeenCalledTimes(1);

    await moduleRef.close();
  });

  it('waits for in-flight deliveries before closing consumer channels on shutdown', async () => {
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

    const consumer = moduleRef.get<MessageConsumer>(MESSAGE_CONSUMER);
    let releaseHandler!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseHandler = resolve;
    });

    await consumer.consume(
      {
        queue: QUEUES.notification,
        consumerName: 'shutdown-consumer',
      },
      async () => {
        await gate;
      },
    );

    const msg = buildAmqpMessage(createSampleEnvelope({ messageId: 'evt-sd' }));
    const inFlightDelivery = amqpMocks.state.consumeHandler!(msg);

    let closed = false;
    const shutdownPromise = moduleRef.close().then(() => {
      closed = true;
    });

    await vi.waitFor(() => {
      expect(amqpMocks.cancel).toHaveBeenCalledWith('ctag-1');
    });
    expect(closed).toBe(false);
    expect(amqpMocks.consumerChannelClose).not.toHaveBeenCalled();

    releaseHandler();
    await Promise.all([inFlightDelivery, shutdownPromise]);

    expect(amqpMocks.ack).toHaveBeenCalledWith(msg);
    expect(amqpMocks.consumerChannelClose).toHaveBeenCalledTimes(1);
    expect(closed).toBe(true);
  });
});
