import { DomainValidationError } from '../../../common/errors/domain.error.js';

export const PAYMENT_ATTEMPT_WINDOW_MS = 60_000;
export const PAYMENT_ACCOUNT_BLOCK_MS = 10 * 60_000;
export const MAX_PAYMENT_ATTEMPTS = 5;

export class PaymentVelocityPolicy {
  private constructor(
    readonly maximumAttempts: number,
    readonly windowMs: number,
    readonly blockDurationMs: number,
  ) {}

  static create(
    maximumAttempts = MAX_PAYMENT_ATTEMPTS,
    windowMs = PAYMENT_ATTEMPT_WINDOW_MS,
    blockDurationMs = PAYMENT_ACCOUNT_BLOCK_MS,
  ): PaymentVelocityPolicy {
    if (
      !Number.isInteger(maximumAttempts) ||
      maximumAttempts < 1 ||
      windowMs <= 0 ||
      blockDurationMs <= 0
    ) {
      throw new DomainValidationError(
        'Invalid payment velocity policy.',
        'FRAUD_INVALID_VELOCITY_POLICY',
      );
    }
    return new PaymentVelocityPolicy(
      maximumAttempts,
      windowMs,
      blockDurationMs,
    );
  }

  windowStart(currentTime: Date): Date {
    return new Date(currentTime.getTime() - this.windowMs);
  }

  blockEnds(currentTime: Date): Date {
    return new Date(currentTime.getTime() + this.blockDurationMs);
  }
}
