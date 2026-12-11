import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express, { type ErrorRequestHandler, type Express } from 'express';
import type { BillerDefinition } from './billers/biller-definition.js';
import { createControlRouter } from './control/control.router.js';
import { ControlState } from './control/control-state.js';
import { simulatedBehavior } from './control/simulated-behavior.js';

export type Logger = (message: string) => void;

const silent: Logger = () => undefined;

export interface BillerApp {
  readonly app: Express;
  readonly control: ControlState;
}

/**
 * Builds the Express app of ONE biller. The order of the steps matters:
 *
 * 1. `/health` and `/__control` come first, so a test can always reach them,
 *    even while the biller is set to be slow or broken;
 * 2. the behavior middleware then delays or fails every business request;
 * 3. the biller's own routes come last;
 * 4. an unknown path is a JSON 404, and a bad request body is a JSON 400.
 */
export function createBillerApp(
  definition: BillerDefinition,
  options: { log?: Logger } = {},
): BillerApp {
  const log = options.log ?? silent;
  const prefixedLog: Logger = (message) => {
    log(`[${definition.code}] ${message}`);
  };

  const app = express();
  const control = new ControlState();

  app.disable('x-powered-by');
  app.set('etag', false);
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      biller: definition.code,
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  app.use(
    '/__control',
    createControlRouter(control, () => definition.reset(), prefixedLog),
  );

  app.use(simulatedBehavior(control));
  definition.register(app);

  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });
  app.use(errorHandler);

  return { app, control };
}

const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error?.type === 'entity.parse.failed') {
    res
      .status(400)
      .json({ error: 'invalid_json', message: 'The request body is not valid JSON' });
    return;
  }

  if (error?.type === 'entity.too.large') {
    res.status(413).json({ error: 'payload_too_large' });
    return;
  }

  res.status(500).json({ error: 'internal_error' });
};

export interface RunningListener {
  readonly code: string;
  /** The port actually bound. Useful when 0 was asked for, to get a free one. */
  readonly port: number;
  close(): Promise<void>;
}

/**
 * Starts one biller on its own port. Rejects if the port cannot be used, for
 * example when it is already taken.
 */
export function startBillerListener(
  definition: BillerDefinition,
  port: number,
  options: { host?: string; log?: Logger } = {},
): Promise<RunningListener> {
  const { app } = createBillerApp(definition, { log: options.log });
  const server: Server = createServer(app);

  return new Promise((resolve, reject) => {
    server.once('error', reject);

    server.listen(port, options.host ?? '127.0.0.1', () => {
      server.off('error', reject);
      const { port: boundPort } = server.address() as AddressInfo;

      resolve({
        code: definition.code,
        port: boundPort,
        close: () => closeServer(server),
      });
    });
  });
}

/**
 * Stops accepting connections and closes idle ones. A request that is still
 * waiting (a long simulated delay) is cut after one second, so a shutdown never hangs.
 */
function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => {
      resolve();
    });
    server.closeIdleConnections();
    setTimeout(() => {
      server.closeAllConnections();
    }, 1000).unref();
  });
}
