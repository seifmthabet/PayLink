export const BILL_INQUIRY_RATE_LIMITER = Symbol('BILL_INQUIRY_RATE_LIMITER');
export const BILL_INQUIRY_LOGGER = Symbol('BILL_INQUIRY_LOGGER');

/**
 * Outbound port for per-actor inquiry throttling. Implementations reject with
 * `RateLimitExceededError` once an actor exhausts its budget.
 */
export interface InquiryRateLimiter {
  consume(actorId: string): void;
}

/**
 * Framework-free logger port. Callers must pass only allowlisted metadata:
 * never customer inputs, biller payloads or other sensitive values.
 */
export interface BillInquiryLogger {
  info(message: string, context: Record<string, unknown>): void;
  warn(message: string, context: Record<string, unknown>): void;
  error(message: string, context: Record<string, unknown>): void;
}
