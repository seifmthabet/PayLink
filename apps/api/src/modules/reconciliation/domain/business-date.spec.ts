import { describe, expect, it } from 'vitest';
import { previousBusinessDate } from './business-date.js';

describe('previousBusinessDate', () => {
  it('uses the previous calendar date in the configured business timezone', () => {
    expect(
      previousBusinessDate(
        new Date('2026-12-13T23:30:00.000Z'),
        'Africa/Cairo',
      ),
    ).toBe('2026-12-13');
  });

  it('handles month and year boundaries in the business timezone', () => {
    expect(
      previousBusinessDate(new Date('2027-01-01T00:15:00.000Z'), 'UTC'),
    ).toBe('2026-12-31');
  });
});
