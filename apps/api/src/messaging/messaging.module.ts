import { Global, Module } from '@nestjs/common';
import type { EventPublisher, JobScheduler } from '@repo/contracts';
import { InMemoryEventPublisher } from './in-memory-event-publisher.js';
import { InMemoryJobScheduler } from './in-memory-job-scheduler.js';
import { EVENT_PUBLISHER, JOB_SCHEDULER } from './messaging.tokens.js';
import { RabbitMqClient } from './rabbitmq.client.js';
import { RabbitMqEventPublisher } from './rabbitmq-event-publisher.js';
import { RabbitMqJobScheduler } from './rabbitmq-job-scheduler.js';

@Global()
@Module({
  providers: [
    RabbitMqClient,
    InMemoryEventPublisher,
    InMemoryJobScheduler,
    RabbitMqEventPublisher,
    RabbitMqJobScheduler,
    {
      provide: EVENT_PUBLISHER,
      inject: [RabbitMqClient, RabbitMqEventPublisher, InMemoryEventPublisher],
      useFactory: (
        client: RabbitMqClient,
        rabbitPublisher: RabbitMqEventPublisher,
        inMemoryPublisher: InMemoryEventPublisher,
      ): EventPublisher =>
        client.isEnabled() ? rabbitPublisher : inMemoryPublisher,
    },
    {
      provide: JOB_SCHEDULER,
      inject: [RabbitMqClient, RabbitMqJobScheduler, InMemoryJobScheduler],
      useFactory: (
        client: RabbitMqClient,
        rabbitScheduler: RabbitMqJobScheduler,
        inMemoryScheduler: InMemoryJobScheduler,
      ): JobScheduler =>
        client.isEnabled() ? rabbitScheduler : inMemoryScheduler,
    },
  ],
  exports: [
    RabbitMqClient,
    EVENT_PUBLISHER,
    JOB_SCHEDULER,
    InMemoryEventPublisher,
    InMemoryJobScheduler,
    RabbitMqEventPublisher,
    RabbitMqJobScheduler,
  ],
})
export class MessagingModule {}
