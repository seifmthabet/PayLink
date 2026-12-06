import { ServiceUnavailableException } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { DATABASE_POOL } from '../../database/database-connection.js';
import { MESSAGING_HEALTH } from '../../messaging/index.js';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  let healthController: HealthController;
  const mockPool = {
    query: vi.fn(),
  };
  const mockMessagingHealth = {
    isEnabled: vi.fn(),
    checkHealth: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    mockPool.query.mockResolvedValue({ rows: [{ '?column?': 1 }] });
    mockMessagingHealth.checkHealth.mockResolvedValue('up');

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        { provide: DATABASE_POOL, useValue: mockPool },
        { provide: MESSAGING_HEALTH, useValue: mockMessagingHealth },
      ],
    }).compile();

    healthController = moduleRef.get<HealthController>(HealthController);
  });

  it('returns healthy status when database and RabbitMQ are up', async () => {
    const result = await healthController.healthCheck();

    expect(mockPool.query).toHaveBeenCalledWith('SELECT 1');
    expect(mockMessagingHealth.checkHealth).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      status: 'healthy',
      timestamp: expect.any(String),
      checks: {
        database: 'up',
        rabbitmq: 'up',
      },
    });
  });

  it('throws ServiceUnavailableException when RabbitMQ is down', async () => {
    mockMessagingHealth.checkHealth.mockResolvedValueOnce('down');

    await expect(healthController.healthCheck()).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('throws ServiceUnavailableException when database check fails', async () => {
    mockPool.query.mockRejectedValueOnce(new Error('connection refused'));

    await expect(healthController.healthCheck()).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
