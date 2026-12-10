import type { Db } from '../db/connection.js';

/**
 * The mock's own clock. Every piece of code asks `clock.now()`, so the control
 * API can move time forward or freeze it consistently across processes.
 */
export class Clock {
  constructor(private readonly db: Db) {}

  now(): Date {
    const state = this.state();
    return state.frozenAt !== null
      ? new Date(state.frozenAt)
      : new Date(Date.now() + state.offsetSeconds * 1000);
  }

  /** ISO 8601 UTC with milliseconds, the format stored in every table. */
  nowIso(): string {
    return this.now().toISOString();
  }

  /** Mock time is real time plus this many seconds (negative moves it back). */
  setOffsetSeconds(seconds: number): void {
    this.db
      .transaction(() => {
        this.setValue('clock_offset_seconds', String(seconds));
        this.deleteValue('clock_frozen_at');
      })
      .immediate();
  }

  /** Mock time stops at this instant until it is reset or given an offset. */
  freeze(at: Date): void {
    this.db
      .transaction(() => {
        this.setValue('clock_frozen_at', at.toISOString());
        this.setValue('clock_offset_seconds', '0');
      })
      .immediate();
  }

  reset(): void {
    this.db
      .transaction(() => {
        this.deleteValue('clock_frozen_at');
        this.deleteValue('clock_offset_seconds');
      })
      .immediate();
  }

  state(): { offsetSeconds: number; frozenAt: string | null } {
    const values = this.db
      .prepare(
        `SELECT key, value FROM meta
         WHERE key IN ('clock_offset_seconds', 'clock_frozen_at')`,
      )
      .all() as Array<{ key: string; value: string }>;
    const settings = new Map(values.map(({ key, value }) => [key, value]));
    return {
      offsetSeconds: Number(settings.get('clock_offset_seconds') ?? 0),
      frozenAt: settings.get('clock_frozen_at') ?? null,
    };
  }

  private setValue(key: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .run(key, value);
  }

  private deleteValue(key: string): void {
    this.db.prepare('DELETE FROM meta WHERE key = ?').run(key);
  }
}
