import {
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EXCHANGES } from '@repo/contracts';
import {
  connect,
  type Channel,
  type ChannelModel,
  type ConfirmChannel,
  type Options,
} from 'amqplib';
import { DomainValidationError, ExternalGatewayError } from '@repo/shared-kernel';
import type { RabbitMqConfig } from './config/rabbitmq.config.js';
import type { HealthCheckStatus, MessagingHealth } from './messaging.health.js';
import {
  assertDelayQueue,
  assertNotificationWaitQueue,
  assertRetryDelayQueue,
  delayQueueName,
  notificationWaitQueueName,
  retryDelayQueueName,
  setupRabbitMqTopology,
} from './rabbitmq.topology.js';

export interface RabbitMqConsumerDefaults {
  readonly prefetch: number;
  readonly maxRetries: number;
  readonly retryDelayMs: number;
  readonly maxRetryDelayMs: number;
}

const INITIAL_RECONNECT_DELAY_MS = 500;
const MAX_RECONNECT_DELAY_MS = 30_000;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Manages the AMQP connection, publisher confirm channel, isolated consumer
 * channels, topology setup, and health probing when `RABBITMQ_URL` is configured.
 */
@Injectable()
export class RabbitMqClient
  implements MessagingHealth, OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(RabbitMqClient.name);
  private readonly url: string | undefined;
  private readonly consumerDefaults: RabbitMqConsumerDefaults;
  private readonly assertedDelayQueues = new Set<string>();
  private readonly assertedRetryDelayQueues = new Set<string>();
  private readonly assertedNotificationWaitQueues = new Set<string>();
  private connection: ChannelModel | undefined;
  private channel: ConfirmChannel | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnectAttempt = 0;
  private connecting: Promise<void> | undefined;
  private stopped = false;

  constructor(private readonly configService: ConfigService) {
    const rmqConfig = this.configService.get<RabbitMqConfig>('rabbitmq');
    const rawUrl =
      rmqConfig?.url ?? this.configService.get<string>('RABBITMQ_URL');
    const trimmed = rawUrl?.trim();
    this.url = trimmed && trimmed.length > 0 ? trimmed : undefined;
    this.consumerDefaults = {
      prefetch: rmqConfig?.prefetch ?? 10,
      maxRetries: rmqConfig?.maxRetries ?? 3,
      retryDelayMs: rmqConfig?.retryDelayMs ?? 1000,
      maxRetryDelayMs: rmqConfig?.maxRetryDelayMs ?? 30_000,
    };
  }

  isEnabled(): boolean {
    return this.url !== undefined;
  }

  getConsumerDefaults(): RabbitMqConsumerDefaults {
    return this.consumerDefaults;
  }

  async onModuleInit(): Promise<void> {
    if (!this.url) {
      this.logger.log(
        'RABBITMQ_URL is not configured; using in-memory messaging implementations',
      );
      return;
    }

    this.stopped = false;

    try {
      await this.connect();
    } catch (error) {
      // A broker outage must not prevent the API from starting: the outbox
      // keeps events pending and we reconnect in the background.
      this.logger.warn(
        `Initial RabbitMQ connection failed: ${errorMessage(error)}; retrying in background`,
      );
      this.scheduleReconnect();
    }
  }

  private async connect(): Promise<void> {
    if (this.connecting) {
      return this.connecting;
    }

    const task = this.establishConnection();
    this.connecting = task;
    try {
      await task;
    } finally {
      if (this.connecting === task) {
        this.connecting = undefined;
      }
    }
  }

  private async establishConnection(): Promise<void> {
    if (!this.url) {
      return;
    }

    let connection = this.connection;
    if (!connection) {
      connection = await connect(this.url);
      const activeConnection = connection;
      activeConnection.on('error', (error: Error) => {
        this.logger.error('Unexpected RabbitMQ connection error', error.stack);
      });
      activeConnection.on('close', () => {
        this.handleConnectionClose(activeConnection);
      });
      this.connection = activeConnection;
    }

    if (this.channel) {
      return;
    }

    const channel = await connection.createConfirmChannel();
    channel.on('error', (error: Error) => {
      this.logger.error('Unexpected RabbitMQ channel error', error.stack);
    });
    channel.on('close', () => {
      this.handleChannelClose(channel);
    });

    await setupRabbitMqTopology(channel);

    if (this.stopped || this.connection !== connection) {
      try {
        await channel.close();
      } catch {
        // The connection already went away; nothing else to clean up.
      }
      return;
    }

    this.channel = channel;
    this.reconnectAttempt = 0;
    this.logger.log('Connected to RabbitMQ and verified messaging topology');
  }

  private handleConnectionClose(connection: ChannelModel): void {
    if (this.connection !== connection) {
      return;
    }

    this.connection = undefined;
    this.channel = undefined;
    this.clearAssertedTopology();

    if (!this.stopped) {
      this.logger.warn('RabbitMQ connection closed; scheduling reconnect');
      this.scheduleReconnect();
    }
  }

  private handleChannelClose(channel: ConfirmChannel): void {
    if (this.channel !== channel) {
      return;
    }

    this.channel = undefined;
    this.clearAssertedTopology();

    if (!this.stopped) {
      this.logger.warn(
        'RabbitMQ publisher channel closed; scheduling reconnect',
      );
      this.scheduleReconnect();
    }
  }

  private clearAssertedTopology(): void {
    this.assertedDelayQueues.clear();
    this.assertedRetryDelayQueues.clear();
    this.assertedNotificationWaitQueues.clear();
  }

  private scheduleReconnect(): void {
    if (this.stopped || !this.url || this.reconnectTimer) {
      return;
    }

    const exponent = Math.min(Math.max(this.reconnectAttempt, 0), 10);
    const delayMs = Math.min(
      INITIAL_RECONNECT_DELAY_MS * 2 ** exponent,
      MAX_RECONNECT_DELAY_MS,
    );
    this.reconnectAttempt += 1;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.reconnect();
    }, delayMs);
    this.reconnectTimer.unref?.();
  }

  private async reconnect(): Promise<void> {
    if (this.stopped) {
      return;
    }

    try {
      await this.connect();
    } catch (error) {
      this.logger.warn(`RabbitMQ reconnect failed: ${errorMessage(error)}`);
      this.scheduleReconnect();
    }
  }

  /**
   * Opens a dedicated AMQP channel for a consumer, completely separate from
   * the publisher confirm channel, and configures channel-level `prefetch`.
   */
  async createConsumerChannel(prefetch: number): Promise<Channel> {
    if (!this.connection) {
      throw new ExternalGatewayError(
        'RabbitMQ connection is not established',
        'MESSAGING_UNAVAILABLE',
      );
    }

    const consumerChannel = await this.connection.createChannel();
    consumerChannel.on('error', (error: Error) => {
      this.logger.error(
        'Unexpected RabbitMQ consumer channel error',
        error.stack,
      );
    });
    await consumerChannel.prefetch(prefetch);
    return consumerChannel;
  }

  async ensureDelayQueue(queue: string, delayMs: number): Promise<string> {
    const channel = this.requireChannel();
    const cacheKey = `${queue}:${delayMs}`;
    const queueName = delayQueueName(queue, delayMs);

    if (this.assertedDelayQueues.has(cacheKey)) {
      return queueName;
    }

    const asserted = await assertDelayQueue(channel, queue, delayMs);
    this.assertedDelayQueues.add(cacheKey);
    return asserted;
  }

  async ensureRetryDelayQueue(queue: string, delayMs: number): Promise<string> {
    const channel = this.requireChannel();
    const cacheKey = `${queue}:${delayMs}`;
    const queueName = retryDelayQueueName(queue, delayMs);

    if (this.assertedRetryDelayQueues.has(cacheKey)) {
      return queueName;
    }

    const asserted = await assertRetryDelayQueue(channel, queue, delayMs);
    this.assertedRetryDelayQueues.add(cacheKey);
    return asserted;
  }

  async ensureNotificationWaitQueue(
    stage: number,
    delayMs: number,
  ): Promise<string> {
    if (!Number.isInteger(stage) || stage <= 0) {
      throw new DomainValidationError(
        `Notification retry stage must be a positive integer, got ${String(stage)}`,
        'INVALID_NOTIFICATION_RETRY_STAGE',
      );
    }
    if (!Number.isInteger(delayMs) || delayMs <= 0) {
      throw new DomainValidationError(
        `Notification retry delayMs must be a positive integer, got ${String(delayMs)}`,
        'INVALID_NOTIFICATION_RETRY_DELAY',
      );
    }

    const channel = this.requireChannel();
    const cacheKey = `${stage}:${delayMs}`;
    const queueName = notificationWaitQueueName(stage, delayMs);

    if (this.assertedNotificationWaitQueues.has(cacheKey)) {
      return queueName;
    }

    const asserted = await assertNotificationWaitQueue(
      channel,
      stage,
      delayMs,
    );
    this.assertedNotificationWaitQueues.add(cacheKey);
    return asserted;
  }

  publishWithConfirm(
    exchange: string,
    routingKey: string,
    content: Buffer,
    options: Options.Publish,
  ): Promise<void> {
    const channel = this.requireChannel();

    return new Promise<void>((resolve, reject) => {
      channel.publish(exchange, routingKey, content, options, (err) => {
        if (err) {
          reject(
            new ExternalGatewayError(
              'Failed to publish message to RabbitMQ',
              'MESSAGING_PUBLISH_FAILED',
              {
                exchange,
                routingKey,
                cause: err instanceof Error ? err.message : String(err),
              },
            ),
          );
          return;
        }
        resolve();
      });
    });
  }

  sendToQueueWithConfirm(
    queue: string,
    content: Buffer,
    options: Options.Publish,
  ): Promise<void> {
    return this.publishWithConfirm('', queue, content, options);
  }

  async checkHealth(): Promise<HealthCheckStatus> {
    if (!this.isEnabled()) {
      return 'up';
    }

    if (!this.connection || !this.channel) {
      return 'down';
    }

    try {
      await this.channel.checkExchange(EXCHANGES.events);
      return 'up';
    } catch {
      return 'down';
    }
  }

  async onApplicationShutdown(signal?: string): Promise<void> {
    this.stopped = true;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }

    if (!this.channel && !this.connection) {
      return;
    }

    this.logger.log(
      `Closing RabbitMQ connection${signal ? ` (signal: ${signal})` : ''}`,
    );

    const channel = this.channel;
    const connection = this.connection;
    this.channel = undefined;
    this.connection = undefined;
    this.clearAssertedTopology();

    try {
      await channel?.close();
    } catch (error) {
      this.logger.warn(
        `Failed to close RabbitMQ channel cleanly: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    try {
      await connection?.close();
    } catch (error) {
      this.logger.error(
        'Failed to close RabbitMQ connection cleanly',
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  private requireChannel(): ConfirmChannel {
    if (!this.channel) {
      throw new ExternalGatewayError(
        'RabbitMQ channel is not connected',
        'MESSAGING_UNAVAILABLE',
      );
    }
    return this.channel;
  }
}
