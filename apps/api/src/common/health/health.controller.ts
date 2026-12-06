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
import type { Pool } from 'pg';
import { DATABASE_POOL } from '../../database/database-connection.js';
import {
  MESSAGING_HEALTH,
  type HealthCheckStatus,
  type MessagingHealth,
} from '../../messaging/index.js';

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
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    @Inject(MESSAGING_HEALTH) private readonly messagingHealth: MessagingHealth,
  ) {}

  @Public()
  @Get('/health')
  @ApiOperation({ summary: 'Check application health' })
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
      this.checkDatabase(),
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

  private async checkDatabase(): Promise<HealthCheckStatus> {
    try {
      await this.pool.query('SELECT 1');
      return 'up';
    } catch {
      return 'down';
    }
  }
}
