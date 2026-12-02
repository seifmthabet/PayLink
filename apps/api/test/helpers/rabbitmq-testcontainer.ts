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

/**
 * Starts a real RabbitMQ container for integration and end-to-end tests,
 * verifies AMQP connectivity, and returns an idempotent `stop()` handle.
 */
export async function startRabbitMqTestBroker(
  options: RabbitMqTestContainerOptions = {},
): Promise<StartedRabbitMqTestBroker> {
  const image = options.image ?? DEFAULT_RABBITMQ_IMAGE;
  const container = await new RabbitMQContainer(image).start();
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
