import { ServiceUnavailableException } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { DATABASE_HEALTH } from '../../database/index.js';
import { MESSAGING_HEALTH } from '../../messaging/index.js';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  let healthController: HealthController;
  const mockDatabaseHealth = {
    checkHealth: vi.fn(),
  };
  const mockMessagingHealth = {
    checkHealth: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    mockDatabaseHealth.checkHealth.mockResolvedValue('up');
    mockMessagingHealth.checkHealth.mockResolvedValue('up');

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        { provide: DATABASE_HEALTH, useValue: mockDatabaseHealth },
        { provide: MESSAGING_HEALTH, useValue: mockMessagingHealth },
      ],
    }).compile();

    healthController = moduleRef.get<HealthController>(HealthController);
  });

  it('returns healthy status when database and RabbitMQ are up', async () => {
    const result = await healthController.healthCheck();

    expect(mockDatabaseHealth.checkHealth).toHaveBeenCalledTimes(1);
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
    mockDatabaseHealth.checkHealth.mockResolvedValueOnce('down');

    await expect(healthController.healthCheck()).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
