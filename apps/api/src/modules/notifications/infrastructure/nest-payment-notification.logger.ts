import { Injectable, Logger } from '@nestjs/common';

import type { PaymentNotificationLogger } from '../application/payment-notification.port.js';

/**
 * Maps the framework-free notification logger port to Nest's logger so the
 * application service never imports `@nestjs/common`.
 */
@Injectable()
export class NestPaymentNotificationLogger implements PaymentNotificationLogger {
  private readonly logger = new Logger('PaymentNotification');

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
