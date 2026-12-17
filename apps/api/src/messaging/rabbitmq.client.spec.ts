import type { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const amqpMocks = vi.hoisted(() => {
  type Handler = (...args: unknown[]) => void;

  const createEmitter = () => {
    const handlers = new Map<string, Handler[]>();
    return {
      on: vi.fn((event: string, handler: Handler) => {
        const list = handlers.get(event) ?? [];
        list.push(handler);
        handlers.set(event, list);
      }),
      emit: (event: string, ...args: unknown[]) => {
        for (const handler of handlers.get(event) ?? []) {
          handler(...args);
        }
      },
    };
  };

  const createChannel = () => {
    const emitter = createEmitter();
    return {
      ...emitter,
      assertExchange: vi.fn().mockResolvedValue({}),
      assertQueue: vi.fn().mockResolvedValue({}),
      bindQueue: vi.fn().mockResolvedValue({}),
      checkExchange: vi.fn().mockResolvedValue({}),
      publish: vi.fn(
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
      ),
      close: vi.fn(async () => {
        emitter.emit('close');
      }),
    };
  };

  const connections: Array<{
    connection: ReturnType<typeof createEmitter> & {
      createConfirmChannel: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
    };
    channel: ReturnType<typeof createChannel>;
  }> = [];

  const createConnection = () => {
    const emitter = createEmitter();
    const channel = createChannel();
    const connection = {
      ...emitter,
      createConfirmChannel: vi.fn().mockResolvedValue(channel),
      close: vi.fn(async () => {
        emitter.emit('close');
      }),
    };
    return { connection, channel };
  };

  const connect = vi.fn(async () => {
    const created = createConnection();
    connections.push(created);
    return created.connection;
  });

  return { connect, connections };
});

vi.mock('amqplib', () => ({
  connect: amqpMocks.connect,
}));

import { ExternalGatewayError } from '../common/errors/domain.error.js';
import type { RabbitMqConfig } from '../config/rabbitmq.config.js';
import { RabbitMqClient } from './rabbitmq.client.js';

function createClient(): RabbitMqClient {
  const config: RabbitMqConfig = {
    url: 'amqp://paylink:dev@localhost:5672',
    prefetch: 10,
    maxRetries: 3,
    retryDelayMs: 100,
    maxRetryDelayMs: 1000,
  };
  const configService = {
    get: (key: string) => (key === 'rabbitmq' ? config : undefined),
  } as unknown as ConfigService;

  return new RabbitMqClient(configService);
}

describe('RabbitMqClient reconnection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    amqpMocks.connections.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('starts without failing when the broker is down and connects once it recovers', async () => {
    vi.useFakeTimers();
    amqpMocks.connect.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const client = createClient();

    await expect(client.onModuleInit()).resolves.toBeUndefined();
    await expect(client.checkHealth()).resolves.toBe('down');
    expect(amqpMocks.connect).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(500);

    await expect(client.checkHealth()).resolves.toBe('up');
    expect(amqpMocks.connect).toHaveBeenCalledTimes(2);
    expect(amqpMocks.connections).toHaveLength(1);

    await client.onApplicationShutdown();
  });

  it('reconnects and restores publishing after the broker closes the connection', async () => {
    vi.useFakeTimers();
    const client = createClient();
    await client.onModuleInit();

    expect(amqpMocks.connections).toHaveLength(1);
    const firstConnection = amqpMocks.connections[0]!;
    await expect(
      client.publishWithConfirm(
        'paylink.events',
        'payment.completed',
        Buffer.from('{}'),
        {},
      ),
    ).resolves.toBeUndefined();

    firstConnection.channel.emit('close');
    firstConnection.connection.emit('close');

    await expect(client.checkHealth()).resolves.toBe('down');
    expect(() =>
      client.publishWithConfirm(
        'paylink.events',
        'payment.completed',
        Buffer.from('{}'),
        {},
      ),
    ).toThrow(ExternalGatewayError);

    await vi.advanceTimersByTimeAsync(500);

    await expect(client.checkHealth()).resolves.toBe('up');
    expect(amqpMocks.connect).toHaveBeenCalledTimes(2);
    expect(amqpMocks.connections).toHaveLength(2);

    await expect(
      client.publishWithConfirm(
        'paylink.events',
        'payment.completed',
        Buffer.from('{}'),
        {},
      ),
    ).resolves.toBeUndefined();
    expect(amqpMocks.connections[1]!.channel.publish).toHaveBeenCalledTimes(1);

    await client.onApplicationShutdown();
  });

  it('cancels pending reconnects during shutdown', async () => {
    vi.useFakeTimers();
    const client = createClient();
    await client.onModuleInit();

    const firstConnection = amqpMocks.connections[0]!;
    firstConnection.connection.emit('close');
    await client.onApplicationShutdown();

    await vi.advanceTimersByTimeAsync(1000);

    expect(amqpMocks.connect).toHaveBeenCalledTimes(1);
  });
});
