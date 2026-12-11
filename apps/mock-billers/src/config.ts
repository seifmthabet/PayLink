import type { BillerDefinition } from './billers/biller-definition.js';

export interface BillerListenerConfig {
  readonly definition: BillerDefinition;
  readonly port: number;
}

/**
 * Decides which port each biller listens on: the environment variable of the
 * biller (for example MOCK_ELECTROCO_PORT) or its default.
 *
 * A malformed or duplicated port stops the app at startup with a clear message,
 * instead of two billers fighting for one port.
 */
export function resolveListeners(
  definitions: readonly BillerDefinition[],
  env: Readonly<Record<string, string | undefined>> = process.env,
): BillerListenerConfig[] {
  const portOwners = new Map<number, string>();

  return definitions.map((definition) => {
    const raw = env[definition.portEnvVar];
    const port = raw === undefined || raw === '' ? definition.defaultPort : parsePort(raw);

    if (port === undefined) {
      throw new Error(
        `${definition.portEnvVar} must be a port number from 1 to 65535, got "${raw}"`,
      );
    }

    const owner = portOwners.get(port);
    if (owner !== undefined) {
      throw new Error(
        `${owner} and ${definition.code} cannot both listen on port ${port}`,
      );
    }
    portOwners.set(port, definition.code);

    return { definition, port };
  });
}

/** The address to listen on. 0.0.0.0 so other containers can reach the mocks. */
export function resolveHost(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  return env.MOCK_BILLERS_HOST || '0.0.0.0';
}

function parsePort(raw: string): number | undefined {
  if (!/^\d+$/.test(raw)) {
    return undefined;
  }

  const port = Number(raw);
  return port >= 1 && port <= 65535 ? port : undefined;
}
