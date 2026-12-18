import { ServiceUnavailableException } from '@nestjs/common';
import type { DatabaseHealth, HealthCheckStatus } from '@repo/database';
import type { MessagingHealth } from '@repo/messaging';

import { WorkerHealthController } from './worker-health.controller.js';

function health(status: HealthCheckStatus): DatabaseHealth & MessagingHealth {
  return {
    checkHealth: async () => status,
    isEnabled: () => true,
  };
}

describe('WorkerHealthController', () => {
  it('reports healthy when PostgreSQL and RabbitMQ are both up', async () => {
    const controller = new WorkerHealthController(health('up'), health('up'));

    const response = await controller.healthCheck();

    expect(response).toMatchObject({
      status: 'healthy',
      checks: { database: 'up', rabbitmq: 'up' },
    });
    expect(Date.parse(response.timestamp)).not.toBeNaN();
  });

  it('returns 503 when the database is down', async () => {
    const controller = new WorkerHealthController(health('down'), health('up'));

    await expect(controller.healthCheck()).rejects.toMatchObject({
      constructor: ServiceUnavailableException,
      response: {
        details: { checks: { database: 'down', rabbitmq: 'up' } },
      },
    });
  });

  it('returns 503 when RabbitMQ is down', async () => {
    const controller = new WorkerHealthController(health('up'), health('down'));

    await expect(controller.healthCheck()).rejects.toMatchObject({
      constructor: ServiceUnavailableException,
      response: {
        details: { checks: { database: 'up', rabbitmq: 'down' } },
      },
    });
  });
});
