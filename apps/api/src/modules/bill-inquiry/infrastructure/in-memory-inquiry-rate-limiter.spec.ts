import type { Clock } from '@repo/shared-kernel';
import { RateLimitExceededError } from '../../../common/errors/domain.error.js';
import {
  InMemoryInquiryRateLimiter,
  type InquiryRateLimitOptions,
} from './in-memory-inquiry-rate-limiter.js';

describe('InMemoryInquiryRateLimiter', () => {
  function createLimiter(options: InquiryRateLimitOptions) {
    let now = new Date('2026-12-16T10:00:00.000Z');
    const clock: Clock = { now: () => now };
    const limiter = new InMemoryInquiryRateLimiter(clock, options);
    return {
      limiter,
      advance(ms: number) {
        now = new Date(now.getTime() + ms);
      },
    };
  }

  it('allows requests up to the limit inside one window', () => {
    const { limiter } = createLimiter({ max: 2, windowMs: 1_000 });

    limiter.consume('user-1');
    limiter.consume('user-1');
  });

  it('rejects the request after the limit with retry details', () => {
    const { limiter } = createLimiter({ max: 2, windowMs: 1_000 });

    limiter.consume('user-1');
    limiter.consume('user-1');

    expect(() => limiter.consume('user-1')).toThrow(RateLimitExceededError);
    try {
      limiter.consume('user-1');
    } catch (error) {
      expect(error).toMatchObject({
        kind: 'RATE_LIMITED',
        code: 'BILL_INQUIRY_RATE_LIMITED',
        details: { limit: 2, windowSeconds: 1, retryAfterSeconds: 1 },
      });
    }
  });

  it('resets the window once it expires', () => {
    const { limiter, advance } = createLimiter({ max: 1, windowMs: 1_000 });

    limiter.consume('user-1');
    expect(() => limiter.consume('user-1')).toThrow(RateLimitExceededError);

    advance(1_000);
    limiter.consume('user-1');
  });

  it('keeps separate counters per authenticated actor', () => {
    const { limiter } = createLimiter({ max: 1, windowMs: 1_000 });

    limiter.consume('user-1');
    limiter.consume('user-2');
    expect(() => limiter.consume('user-1')).toThrow(RateLimitExceededError);
  });

  it('validates its configuration', () => {
    const clock: Clock = { now: () => new Date() };
    expect(
      () => new InMemoryInquiryRateLimiter(clock, { max: 0, windowMs: 1 }),
    ).toThrow();
    expect(
      () => new InMemoryInquiryRateLimiter(clock, { max: 1, windowMs: 0 }),
    ).toThrow();
  });
});
