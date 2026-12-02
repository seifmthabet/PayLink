/**
 * Injection token for the sleep port used while waiting on an in-progress key.
 */
export const SLEEPER = Symbol('SLEEPER');

/**
 * Port for waiting between polls, so tests can run without real delays.
 */
export interface Sleeper {
  wait(ms: number): Promise<void>;
}

export class TimeoutSleeper implements Sleeper {
  wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }
}
