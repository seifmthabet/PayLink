import type { Express } from 'express';

/**
 * One mock biller. Adding a biller mock means writing one of these and adding it
 * to `BILLER_DEFINITIONS`; the shared server code (listener, `/health`,
 * `/__control`, delay and failure behavior) is the same for all of them.
 */
export interface BillerDefinition {
  /** The catalog biller code the real adapter uses, for example ELECTROCO. */
  readonly code: string;
  readonly name: string;
  /** The port this biller listens on unless the environment overrides it. */
  readonly defaultPort: number;
  /** The environment variable that overrides the port, for example MOCK_ELECTROCO_PORT. */
  readonly portEnvVar: string;

  /**
   * Adds the biller's own routes (inquiry, payment, status, settlement, ...).
   *
   * They run behind the shared behavior middleware, so a request can be delayed
   * or failed by `/__control`. A route reads the settings of the current request
   * from `res.locals.control` (a ControlSettings value). The biller needs its own
   * body parser when it does not speak JSON, for example `express.text` for XML.
   */
  register(app: Express): void;

  /** Forgets the biller's in-memory data. Called by `POST /__control/reset`. */
  reset(): void;
}
