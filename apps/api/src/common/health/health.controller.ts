import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { DATABASE_HEALTH, type DatabaseHealth } from '../../database/index.js';
import {
  MESSAGING_HEALTH,
  type MessagingHealth,
} from '../../messaging/index.js';
import type { HealthCheckStatus } from './health-status.js';

export interface HealthCheckResponse {
  status: 'healthy';
  timestamp: string;
  checks: {
    database: HealthCheckStatus;
    rabbitmq: HealthCheckStatus;
  };
}

@ApiTags('Platform')
@Controller()
export class HealthController {
  constructor(
    @Inject(DATABASE_HEALTH)
    private readonly databaseHealth: DatabaseHealth,
    @Inject(MESSAGING_HEALTH) private readonly messagingHealth: MessagingHealth,
  ) {}

  @Public()
  @Get('/health')
  @ApiOperation({
    operationId: 'getHealth',
    summary: 'Check application health',
  })
  @ApiOkResponse({
    description: 'Application is healthy',
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['healthy'] },
        timestamp: { type: 'string', format: 'date-time' },
        checks: {
          type: 'object',
          properties: {
            database: { type: 'string', enum: ['up', 'down'] },
            rabbitmq: { type: 'string', enum: ['up', 'down'] },
          },
        },
      },
    },
  })
  @ApiServiceUnavailableResponse({ description: 'Application is not ready' })
  async healthCheck(): Promise<HealthCheckResponse> {
    const [database, rabbitmq] = await Promise.all([
      this.databaseHealth.checkHealth(),
      this.messagingHealth.checkHealth(),
    ]);

    const timestamp = new Date().toISOString();
    const checks = { database, rabbitmq };

    if (database === 'down' || rabbitmq === 'down') {
      throw new ServiceUnavailableException({
        message: 'Application is not ready',
        details: { checks },
      });
    }

    return {
      status: 'healthy',
      timestamp,
      checks,
    };
  }
}
