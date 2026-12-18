import { Global, Module } from '@nestjs/common';
import type { EventPublisher, JobScheduler } from '@repo/contracts';
import { InMemoryEventPublisher } from './in-memory-event-publisher.js';
import { InMemoryJobScheduler } from './in-memory-job-scheduler.js';
import { InMemoryMessageConsumer } from './in-memory-message-consumer.js';
import type { MessageConsumer } from './message-consumer.port.js';
import {
  EVENT_PUBLISHER,
  JOB_SCHEDULER,
  MESSAGE_CONSUMER,
  MESSAGING_HEALTH,
} from './messaging.tokens.js';
import { RabbitMqClient } from './rabbitmq.client.js';
import { RabbitMqEventPublisher } from './rabbitmq-event-publisher.js';
import { RabbitMqJobScheduler } from './rabbitmq-job-scheduler.js';
import { RabbitMqMessageConsumer } from './rabbitmq-message-consumer.js';
import { WAIT_QUEUE_PUBLISHER } from './wait-queue.port.js';

@Global()
@Module({
  providers: [
    RabbitMqClient,
    InMemoryEventPublisher,
    InMemoryJobScheduler,
    InMemoryMessageConsumer,
    RabbitMqEventPublisher,
    RabbitMqJobScheduler,
    RabbitMqMessageConsumer,
    {
      provide: MESSAGING_HEALTH,
      useExisting: RabbitMqClient,
    },
    {
      provide: WAIT_QUEUE_PUBLISHER,
      useExisting: RabbitMqClient,
    },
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
    {
      provide: MESSAGE_CONSUMER,
      inject: [
        RabbitMqClient,
        RabbitMqMessageConsumer,
        InMemoryMessageConsumer,
      ],
      useFactory: (
        client: RabbitMqClient,
        rabbitConsumer: RabbitMqMessageConsumer,
        inMemoryConsumer: InMemoryMessageConsumer,
      ): MessageConsumer =>
        client.isEnabled() ? rabbitConsumer : inMemoryConsumer,
    },
  ],
  exports: [
    EVENT_PUBLISHER,
    JOB_SCHEDULER,
    MESSAGE_CONSUMER,
    MESSAGING_HEALTH,
    WAIT_QUEUE_PUBLISHER,
  ],
})
export class MessagingModule {}
