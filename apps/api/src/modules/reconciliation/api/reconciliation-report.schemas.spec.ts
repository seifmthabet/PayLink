import { describe, expect, it } from 'vitest';
import { businessDateSchema } from './reconciliation-report.schemas.js';

describe('businessDateSchema', () => {
  it('accepts real ISO calendar dates and rejects malformed or impossible dates', () => {
    expect(businessDateSchema.safeParse('2026-12-12').success).toBe(true);
    expect(businessDateSchema.safeParse('2026-02-30').success).toBe(false);
    expect(businessDateSchema.safeParse('12-12-2026').success).toBe(false);
  });
});
