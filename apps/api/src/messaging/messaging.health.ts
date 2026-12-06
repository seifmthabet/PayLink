/**
 * Framework-free health port for the messaging infrastructure.
 *
 * Consumers such as the health controller depend on this port instead of a
 * concrete RabbitMQ adapter, so the transport can be swapped without leaking
 * AMQP details into the rest of the application.
 */
import type { HealthCheckStatus } from '../common/health/health-status.js';

export type { HealthCheckStatus };

export interface MessagingHealth {
  isEnabled(): boolean;
  checkHealth(): Promise<HealthCheckStatus>;
}
