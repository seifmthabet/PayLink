import { Injectable, Logger } from '@nestjs/common';
import type { PaymentNotificationLogger } from '@repo/notifications';

/**
 * Structured logger adapter for the worker. Notification services log only
 * safe identifiers, statuses, error codes, and queue metadata through this
 * port; message bodies, phone numbers, and credentials are never included.
 */
@Injectable()
export class NotificationDeliveryLogger implements PaymentNotificationLogger {
  private readonly logger = new Logger('NotificationsWorker');

  info(message: string, context: Record<string, unknown>): void {
    this.logger.log(context, message);
  }

  warn(message: string, context: Record<string, unknown>): void {
    this.logger.warn(context, message);
  }

  error(message: string, context: Record<string, unknown>): void {
    this.logger.error(context, message);
  }
}
