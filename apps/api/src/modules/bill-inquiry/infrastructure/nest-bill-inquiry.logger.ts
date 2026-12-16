import { Injectable, Logger } from '@nestjs/common';

import type { BillInquiryLogger } from '../application/bill-inquiry.port.js';

/**
 * Maps the framework-free inquiry logger port to Nest's logger. The
 * application service never imports `@nestjs/common` and only passes
 * allowlisted, non-sensitive context.
 */
@Injectable()
export class NestBillInquiryLogger implements BillInquiryLogger {
  private readonly logger = new Logger('BillInquiry');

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
