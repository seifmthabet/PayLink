import { describe, expect, it, vi } from 'vitest';

import type { Clock } from './clock';
import { SystemClock } from './system-clock';

class FixedClock implements Clock {
  constructor(private readonly instant: Date) {}

  now(): Date {
    return new Date(this.instant);
  }
}

describe('Clock', () => {
  it('is injectable through the Clock port', () => {
    const fixed = new FixedClock(new Date('2026-01-02T03:04:05.000Z'));
    const readIsoTime = (clock: Clock): string => clock.now().toISOString();

    expect(readIsoTime(fixed)).toBe('2026-01-02T03:04:05.000Z');
  });
});

describe('SystemClock', () => {
  it('returns the current time', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-02T03:04:05.000Z'));

    try {
      expect(new SystemClock().now().toISOString()).toBe(
        '2026-01-02T03:04:05.000Z',
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns a fresh Date on every call', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-02T03:04:05.000Z'));

    try {
      const clock = new SystemClock();
      const first = clock.now();
      const second = clock.now();

      expect(first).not.toBe(second);

      first.setUTCFullYear(1999);
      expect(clock.now().getUTCFullYear()).toBe(2026);
    } finally {
      vi.useRealTimers();
    }
  });
});
