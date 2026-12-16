import type { Clock } from '@repo/shared-kernel';

import { RateLimitExceededError } from '../../../common/errors/domain.error.js';
import type { InquiryRateLimiter } from '../application/bill-inquiry.port.js';

export const DEFAULT_INQUIRY_RATE_LIMIT_MAX = 20;
export const DEFAULT_INQUIRY_RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_MAX_TRACKED_ACTORS = 10_000;

export interface InquiryRateLimitOptions {
  readonly max: number;
  readonly windowMs: number;
}

interface WindowEntry {
  count: number;
  resetAt: number;
}

/**
 * Process-local fixed-window limiter keyed by authenticated actor. It is
 * deliberately small and framework-free so it can protect the biller call
 * before any catalog or provider work starts, without adding a dependency.
 */
export class InMemoryInquiryRateLimiter implements InquiryRateLimiter {
  private readonly windows = new Map<string, WindowEntry>();
  private readonly max: number;
  private readonly windowMs: number;
  private readonly maxTrackedActors: number;

  constructor(
    private readonly clock: Clock,
    options: InquiryRateLimitOptions = {
      max: DEFAULT_INQUIRY_RATE_LIMIT_MAX,
      windowMs: DEFAULT_INQUIRY_RATE_LIMIT_WINDOW_MS,
    },
    maxTrackedActors = DEFAULT_MAX_TRACKED_ACTORS,
  ) {
    if (!Number.isInteger(options.max) || options.max < 1) {
      throw new Error('Inquiry rate limit max must be a positive integer');
    }
    if (!Number.isInteger(options.windowMs) || options.windowMs < 1) {
      throw new Error('Inquiry rate limit window must be a positive integer');
    }
    if (!Number.isInteger(maxTrackedActors) || maxTrackedActors < 1) {
      throw new Error('Max tracked actors must be a positive integer');
    }
    this.max = options.max;
    this.windowMs = options.windowMs;
    this.maxTrackedActors = maxTrackedActors;
  }

  consume(actorId: string): void {
    const key = actorId.trim() || 'anonymous';
    const now = this.clock.now().getTime();
    this.pruneExpired(now);

    let entry = this.windows.get(key);
    if (entry === undefined || entry.resetAt <= now) {
      if (entry === undefined) {
        this.ensureCapacity();
      }
      entry = { count: 0, resetAt: now + this.windowMs };
      this.windows.set(key, entry);
    }

    if (entry.count >= this.max) {
      const retryAfterMs = Math.max(1, entry.resetAt - now);
      throw new RateLimitExceededError(
        'Too many bill inquiries. Please try again later.',
        'BILL_INQUIRY_RATE_LIMITED',
        {
          limit: this.max,
          windowSeconds: Math.ceil(this.windowMs / 1_000),
          retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
        },
      );
    }

    entry.count += 1;
  }

  private pruneExpired(now: number): void {
    for (const [key, entry] of this.windows) {
      if (entry.resetAt <= now) {
        this.windows.delete(key);
      }
    }
  }

  private ensureCapacity(): void {
    if (this.windows.size < this.maxTrackedActors) {
      return;
    }
    const oldest = this.windows.keys().next();
    if (!oldest.done) {
      this.windows.delete(oldest.value);
    }
  }
}
