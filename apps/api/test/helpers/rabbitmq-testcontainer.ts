import {
  RabbitMQContainer,
  type StartedRabbitMQContainer,
} from '@testcontainers/rabbitmq';
import { connect } from 'amqplib';

export interface RabbitMqTestContainerOptions {
  image?: string;
}

export interface StartedRabbitMqTestBroker {
  container: StartedRabbitMQContainer;
  amqpUrl: string;
  stop: () => Promise<void>;
}

const DEFAULT_RABBITMQ_IMAGE = 'rabbitmq:4-management-alpine';
// Under parallel e2e container startup, RabbitMQ 4 can take >30s (the
// testcontainers default) to enable plugins and log "Server startup complete".
const RABBITMQ_STARTUP_TIMEOUT_MS = 90_000;

/**
 * Starts a real RabbitMQ container for integration and end-to-end tests,
 * verifies AMQP connectivity, and returns an idempotent `stop()` handle.
 */
export async function startRabbitMqTestBroker(
  options: RabbitMqTestContainerOptions = {},
): Promise<StartedRabbitMqTestBroker> {
  const image = options.image ?? DEFAULT_RABBITMQ_IMAGE;
  const container = await new RabbitMQContainer(image)
    .withStartupTimeout(RABBITMQ_STARTUP_TIMEOUT_MS)
    .start();
  const amqpUrl = container.getAmqpUrl();

  try {
    const connection = await connect(amqpUrl);
    await connection.close();

    let stopPromise: Promise<void> | undefined;
    const stop = (): Promise<void> => {
      if (!stopPromise) {
        stopPromise = container.stop().then(() => undefined);
      }
      return stopPromise;
    };

    return {
      container,
      amqpUrl,
      stop,
    };
  } catch (error) {
    await container.stop();
    throw error;
  }
}
