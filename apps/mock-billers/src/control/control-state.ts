/** Longest artificial delay a test may ask for: two minutes. */
export const MAX_DELAY_MS = 120_000;

/**
 * How a mock biller misbehaves on purpose (decision D2-097). Tests change these
 * with `POST /__control` to create the hard cases: a slow answer, a refusal,
 * a duplicated callback.
 */
export interface ControlSettings {
  /** Milliseconds the biller waits before answering a business request. */
  readonly delayMs: number;
  /**
   * `null` for normal behavior. A value makes the biller fail:
   * - `SERVER_ERROR` answers HTTP 500;
   * - `DROP_CONNECTION` closes the connection without answering;
   * - any other code is the biller's own error code, which that biller's
   *   routes turn into a refusal (ElectroCo, AquaCo and TopUpNet each map it).
   */
  readonly failWith: string | null;
  /** Async billers (TopUpNet) call the callback URL twice (hard case 6). */
  readonly duplicateCallback: boolean;
}

/** A partial change: only the settings that are present are updated. */
export interface ControlUpdate {
  delayMs?: number;
  failWith?: string | null;
  duplicateCallback?: boolean;
}

export const DEFAULT_CONTROL_SETTINGS: ControlSettings = Object.freeze({
  delayMs: 0,
  failWith: null,
  duplicateCallback: false,
});

/** The current settings of ONE biller. Every listener has its own, so tests can break one biller only. */
export class ControlState {
  private settings: ControlSettings = DEFAULT_CONTROL_SETTINGS;

  /** A copy, so a caller can never change the state by mutating what it got. */
  snapshot(): ControlSettings {
    return { ...this.settings };
  }

  apply(update: ControlUpdate): void {
    this.settings = {
      delayMs: update.delayMs ?? this.settings.delayMs,
      // null is a real value here (it clears the failure), so only undefined means "unchanged".
      failWith:
        update.failWith === undefined ? this.settings.failWith : update.failWith,
      duplicateCallback:
        update.duplicateCallback ?? this.settings.duplicateCallback,
    };
  }

  reset(): void {
    this.settings = DEFAULT_CONTROL_SETTINGS;
  }
}
