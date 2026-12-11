import type { RequestHandler } from 'express';
import type { ControlState } from './control-state.js';

/** Failure codes every biller understands without knowing anything about the biller. */
export const FAILURE_CODES = {
  SERVER_ERROR: 'SERVER_ERROR',
  DROP_CONNECTION: 'DROP_CONNECTION',
} as const;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Applies the control settings to every business request (not to `/health` or
 * `/__control`, which are mounted before it).
 *
 * - waits `delayMs`, then
 * - closes the connection for DROP_CONNECTION, or answers 500 for SERVER_ERROR;
 * - for anything else, hands the settings to the biller's own routes in
 *   `res.locals.control`, so a biller can turn a failure code into its own refusal.
 *
 * The settings are read once when the request arrives. A request that is already
 * waiting is not affected by a later change, and it is still processed after the
 * caller gave up, like a real biller that is merely slow (hard case 2).
 */
export function simulatedBehavior(control: ControlState): RequestHandler {
  return async (req, res, next) => {
    const settings = control.snapshot();
    res.locals.control = settings;

    if (settings.delayMs > 0) {
      await sleep(settings.delayMs);
    }

    if (settings.failWith === FAILURE_CODES.DROP_CONNECTION) {
      req.socket.destroy();
      return;
    }

    if (settings.failWith === FAILURE_CODES.SERVER_ERROR) {
      res.status(500).json({ error: 'simulated_server_error' });
      return;
    }

    next();
  };
}
