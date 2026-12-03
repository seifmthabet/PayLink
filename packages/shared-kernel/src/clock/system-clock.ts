import type { Clock } from './clock';

/**
 * Default {@link Clock} implementation backed by the system clock.
 *
 * Each call returns a new `Date`, so callers cannot mutate shared state.
 */
export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
