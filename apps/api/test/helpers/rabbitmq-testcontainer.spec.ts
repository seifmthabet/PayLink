import { vi } from 'vitest';

const rabbitMocks = vi.hoisted(() => {
  const stop = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const getAmqpUrl = vi
    .fn<() => string>()
    .mockReturnValue('amqp://guest:guest@localhost:56721');

  const startedContainer = {
    stop,
    getAmqpUrl,
  };

  const start = vi.fn().mockResolvedValue(startedContainer);
  const builder = {
    withStartupTimeout: vi.fn(),
    start,
  };
  builder.withStartupTimeout.mockReturnValue(builder);
  const RabbitMQContainer = vi.fn(function () {
    return builder;
  });

  const connectionClose = vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined);
  const connect = vi.fn().mockResolvedValue({ close: connectionClose });

  return {
    RabbitMQContainer,
    builder,
    startedContainer,
    start,
    stop,
    getAmqpUrl,
    connect,
    connectionClose,
  };
});

vi.mock('@testcontainers/rabbitmq', () => ({
  RabbitMQContainer: rabbitMocks.RabbitMQContainer,
}));

vi.mock('amqplib', () => ({
  connect: rabbitMocks.connect,
}));

import { startRabbitMqTestBroker } from './rabbitmq-testcontainer.js';

describe('startRabbitMqTestBroker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rabbitMocks.builder.withStartupTimeout.mockReturnValue(rabbitMocks.builder);
    rabbitMocks.start.mockResolvedValue(rabbitMocks.startedContainer);
    rabbitMocks.stop.mockResolvedValue(undefined);
    rabbitMocks.connect.mockResolvedValue({
      close: rabbitMocks.connectionClose,
    });
    rabbitMocks.connectionClose.mockResolvedValue(undefined);
  });

  it('starts a RabbitMQ container, verifies AMQP connectivity, and stops idempotently', async () => {
    const broker = await startRabbitMqTestBroker();

    expect(rabbitMocks.RabbitMQContainer).toHaveBeenCalledWith(
      'rabbitmq:4-management-alpine',
    );
    expect(rabbitMocks.builder.withStartupTimeout).toHaveBeenCalledWith(90_000);
    expect(rabbitMocks.start).toHaveBeenCalledTimes(1);
    expect(rabbitMocks.connect).toHaveBeenCalledWith(
      'amqp://guest:guest@localhost:56721',
    );
    expect(rabbitMocks.connectionClose).toHaveBeenCalledTimes(1);
    expect(broker.amqpUrl).toBe('amqp://guest:guest@localhost:56721');

    await Promise.all([broker.stop(), broker.stop()]);
    await broker.stop();

    expect(rabbitMocks.stop).toHaveBeenCalledTimes(1);
  });

  it('stops the container if AMQP readiness check fails', async () => {
    rabbitMocks.connect.mockRejectedValueOnce(new Error('broker unreachable'));

    await expect(startRabbitMqTestBroker()).rejects.toThrow(
      'broker unreachable',
    );

    expect(rabbitMocks.stop).toHaveBeenCalledTimes(1);
  });
});
