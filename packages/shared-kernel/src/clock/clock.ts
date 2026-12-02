/**
 * Port for reading the current time.
 *
 * Consumers depend on this interface instead of `Date.now()` so tests can
 * inject a deterministic clock.
 */
export interface Clock {
  now(): Date;
}
