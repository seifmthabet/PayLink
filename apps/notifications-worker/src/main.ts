import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import type { NotificationsWorkerConfig } from './config/worker.config.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  app.enableShutdownHooks();

  const configService = app.get(ConfigService);
  const config = configService.get<NotificationsWorkerConfig>(
    'notificationsWorker',
  );
  const port = config?.port ?? 3001;
  await app.listen(port, '0.0.0.0');
}

await bootstrap();
