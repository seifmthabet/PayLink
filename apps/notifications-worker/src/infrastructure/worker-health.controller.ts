import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  DATABASE_HEALTH,
  type DatabaseHealth,
  type HealthCheckStatus,
} from '@repo/database';
import { MESSAGING_HEALTH, type MessagingHealth } from '@repo/messaging';

export interface WorkerHealthResponse {
  status: 'healthy';
  timestamp: string;
  checks: {
    database: HealthCheckStatus;
    rabbitmq: HealthCheckStatus;
  };
}

@Controller()
export class WorkerHealthController {
  constructor(
    @Inject(DATABASE_HEALTH)
    private readonly databaseHealth: DatabaseHealth,
    @Inject(MESSAGING_HEALTH)
    private readonly messagingHealth: MessagingHealth,
  ) {}

  @Get('/health')
  async healthCheck(): Promise<WorkerHealthResponse> {
    const [database, rabbitmq] = await Promise.all([
      this.databaseHealth.checkHealth(),
      this.messagingHealth.checkHealth(),
    ]);

    const timestamp = new Date().toISOString();
    const checks = { database, rabbitmq };

    if (database === 'down' || rabbitmq === 'down') {
      throw new ServiceUnavailableException({
        message: 'Notifications worker is not ready',
        details: { checks },
      });
    }

    return { status: 'healthy', timestamp, checks };
  }
}
