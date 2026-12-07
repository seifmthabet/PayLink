import { Injectable, Logger } from '@nestjs/common';

import type { BillerOutcomeLogger } from '../application/biller-outcome.port.js';

/**
 * Maps the framework-free outcome logger port to Nest's logger. The
 * application handler never imports `@nestjs/common`.
 */
@Injectable()
export class NestBillerOutcomeLogger implements BillerOutcomeLogger {
  private readonly logger = new Logger('BillerOutcome');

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
