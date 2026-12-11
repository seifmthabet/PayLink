import { Router } from 'express';
import type { ControlState } from './control-state.js';
import { parseControlUpdate } from './control-update.js';

/**
 * The test-only control surface of one biller, mounted at `/__control`:
 *
 * - `GET  /__control`       the current settings
 * - `POST /__control`       change some settings (see ControlUpdate)
 * - `POST /__control/reset` back to normal behavior and forget the biller's data
 */
export function createControlRouter(
  control: ControlState,
  onReset: () => void,
  log: (message: string) => void,
): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(control.snapshot());
  });

  router.post('/', (req, res) => {
    const parsed = parseControlUpdate(req.body);

    if (!parsed.ok) {
      res
        .status(400)
        .json({ error: 'invalid_control_settings', details: parsed.errors });
      return;
    }

    control.apply(parsed.value);
    log(`control updated: ${JSON.stringify(control.snapshot())}`);
    res.json(control.snapshot());
  });

  router.post('/reset', (_req, res) => {
    control.reset();
    onReset();
    log('control reset');
    res.json(control.snapshot());
  });

  return router;
}
