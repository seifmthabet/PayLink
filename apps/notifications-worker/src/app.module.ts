import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule, databaseConfig } from '@repo/database';
import { MessagingModule, rabbitmqConfig } from '@repo/messaging';

import {
  notificationsWorkerConfig,
  validateWorkerEnv,
} from './config/worker.config.js';
import { NotificationsWorkerModule } from './worker.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [databaseConfig, rabbitmqConfig, notificationsWorkerConfig],
      validate: validateWorkerEnv,
    }),
    DatabaseModule,
    MessagingModule,
    NotificationsWorkerModule,
  ],
})
export class AppModule {}
