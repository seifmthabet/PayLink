import type { BillerDefinition } from './billers/biller-definition.js';

/**
 * All configuration comes from environment variables with defaults, and is
 * validated once at start-up (fail fast). See the spec, section 5.
 *
 * The secrets below are test values only. Never reuse them anywhere real.
 */

export type BillMode = 'consumable' | 'reusable';
export type RequestLogMode = 'all' | 'errors' | 'off';

export interface BillerListenerConfig {
  readonly definition: BillerDefinition;
  readonly port: number;
}

export interface Config {
  /** Ports. 0 asks the OS for a free port (tests). */
  controlPort: number;
  electrocoPort: number;
  aquacoPort: number;
  topupnetPort: number;
  /** `null` when NETCO_PORT=off: NetCo is optional. */
  netcoPort: number | null;
  bindHost: string;
  dbPath: string;
  seedOnStart: boolean;
  /** `consumable`: a bill can be paid once. `reusable`: bills are never used up (load tests). */
  billMode: BillMode;
  /** Multiplies every delay and callback delay. 0 disables delays. */
  delayScale: number;
  aquacoMinDelayMs: number;
  aquacoMaxDelayMs: number;
  electrocoDelayMs: number;
  topupnetCallbackDelayMs: number;
  topupnetCallbackRetriesMs: readonly number[];
  topupnetCallbackSecret: string;
  /** `keyId` to secret, for the ElectroCo v2 signatures. */
  electrocoV2Keys: Readonly<Record<string, string>>;
  signatureSkewSeconds: number;
  netcoResultDelayMs: number;
  requestLog: RequestLogMode;
  randomSeed: number;
  /** When set, every control call needs the header `X-Control-Token`. */
  controlToken: string | null;
  /** Time zone of the business date (settlement day). */
  tzBusiness: string;
}

export class ConfigError extends Error {
  constructor(public readonly problems: readonly string[]) {
    super(`Invalid configuration:\n- ${problems.join('\n- ')}`);
    this.name = 'ConfigError';
  }
}

export type Env = Readonly<Record<string, string | undefined>>;

const MAX_PORT = 65_535;
const MAX_DELAY_MS = 600_000;

/** Reads and validates the environment. Collects every problem before failing. */
export function loadConfig(env: Env = process.env): Config {
  const problems: string[] = [];
  const reader = new Reader(env, problems);

  const aquacoMinDelayMs = reader.integer(
    'AQUACO_MIN_DELAY_MS',
    2000,
    0,
    MAX_DELAY_MS,
  );
  const aquacoMaxDelayMs = reader.integer(
    'AQUACO_MAX_DELAY_MS',
    4000,
    0,
    MAX_DELAY_MS,
  );
  if (aquacoMinDelayMs > aquacoMaxDelayMs) {
    problems.push(
      'AQUACO_MIN_DELAY_MS must not be greater than AQUACO_MAX_DELAY_MS',
    );
  }

  const config: Config = {
    controlPort: reader.port('CONTROL_PORT', 4000),
    electrocoPort: reader.port('ELECTROCO_PORT', 4001),
    aquacoPort: reader.port('AQUACO_PORT', 4002),
    topupnetPort: reader.port('TOPUPNET_PORT', 4003),
    netcoPort: reader.optionalPort('NETCO_PORT', 4004),
    bindHost: reader.text('BIND_HOST', '0.0.0.0'),
    dbPath: reader.text('DB_PATH', './data/mock-billers.sqlite'),
    seedOnStart: reader.boolean('SEED_ON_START', true),
    billMode: reader.choice(
      'BILL_MODE',
      ['consumable', 'reusable'],
      'consumable',
    ),
    delayScale: reader.decimal('DELAY_SCALE', 1, 0, 100),
    aquacoMinDelayMs,
    aquacoMaxDelayMs,
    electrocoDelayMs: reader.integer(
      'ELECTROCO_DELAY_MS',
      150,
      0,
      MAX_DELAY_MS,
    ),
    topupnetCallbackDelayMs: reader.integer(
      'TOPUPNET_CALLBACK_DELAY_MS',
      5000,
      0,
      MAX_DELAY_MS * 10,
    ),
    topupnetCallbackRetriesMs: reader.integerList(
      'TOPUPNET_CALLBACK_RETRIES_MS',
      [1000, 5000, 15000],
    ),
    topupnetCallbackSecret: reader.text(
      'TOPUPNET_CALLBACK_SECRET',
      'test-secret-topupnet-callback',
    ),
    electrocoV2Keys: reader.keyList(
      'ELECTROCO_V2_KEYS',
      'paylink-test=test-secret-electroco-v2',
    ),
    signatureSkewSeconds: reader.integer(
      'SIGNATURE_SKEW_SECONDS',
      300,
      1,
      86_400,
    ),
    netcoResultDelayMs: reader.integer(
      'NETCO_RESULT_DELAY_MS',
      60_000,
      0,
      MAX_DELAY_MS * 10,
    ),
    requestLog: reader.choice('REQUEST_LOG', ['all', 'errors', 'off'], 'all'),
    randomSeed: reader.integer('RANDOM_SEED', 42, 0, 2_147_483_647),
    controlToken: reader.optionalText('CONTROL_TOKEN'),
    tzBusiness: reader.timeZone('TZ_BUSINESS', 'Africa/Cairo'),
  };

  checkDuplicatePorts(config, problems);

  if (problems.length > 0) {
    throw new ConfigError(problems);
  }

  return config;
}

function checkDuplicatePorts(config: Config, problems: string[]): void {
  const ports: Array<[string, number | null]> = [
    ['CONTROL_PORT', config.controlPort],
    ['ELECTROCO_PORT', config.electrocoPort],
    ['AQUACO_PORT', config.aquacoPort],
    ['TOPUPNET_PORT', config.topupnetPort],
    ['NETCO_PORT', config.netcoPort],
  ];
  const seen = new Map<number, string>();

  for (const [name, port] of ports) {
    // 0 means "any free port", so several listeners may all use it.
    if (port === null || port === 0) continue;

    const other = seen.get(port);
    if (other !== undefined) {
      problems.push(`${other} and ${name} cannot both use port ${port}`);
    } else {
      seen.set(port, name);
    }
  }
}

/** Typed readers over the environment. Each records a problem instead of throwing. */
class Reader {
  constructor(
    private readonly env: Env,
    private readonly problems: string[],
  ) {}

  private raw(name: string): string | undefined {
    const value = this.env[name]?.trim();
    return value === undefined || value === '' ? undefined : value;
  }

  text(name: string, fallback: string): string {
    return this.raw(name) ?? fallback;
  }

  optionalText(name: string): string | null {
    return this.raw(name) ?? null;
  }

  port(name: string, fallback: number): number {
    return this.integer(name, fallback, 0, MAX_PORT);
  }

  /** A port that can be turned off with the word `off`. */
  optionalPort(name: string, fallback: number): number | null {
    if (this.raw(name)?.toLowerCase() === 'off') return null;
    return this.port(name, fallback);
  }

  integer(name: string, fallback: number, min: number, max: number): number {
    const value = this.raw(name);
    if (value === undefined) return fallback;

    const parsed = /^\d+$/.test(value) ? Number(value) : Number.NaN;
    if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
      this.problems.push(
        `${name} must be a whole number from ${min} to ${max}, got "${value}"`,
      );
      return fallback;
    }

    return parsed;
  }

  decimal(name: string, fallback: number, min: number, max: number): number {
    const value = this.raw(name);
    if (value === undefined) return fallback;

    const parsed = /^\d+(\.\d+)?$/.test(value) ? Number(value) : Number.NaN;
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
      this.problems.push(
        `${name} must be a number from ${min} to ${max}, got "${value}"`,
      );
      return fallback;
    }

    return parsed;
  }

  boolean(name: string, fallback: boolean): boolean {
    const value = this.raw(name)?.toLowerCase();
    if (value === undefined) return fallback;
    if (value === 'true' || value === '1') return true;
    if (value === 'false' || value === '0') return false;

    this.problems.push(`${name} must be true or false, got "${value}"`);
    return fallback;
  }

  choice<T extends string>(
    name: string,
    allowed: readonly T[],
    fallback: T,
  ): T {
    const value = this.raw(name);
    if (value === undefined) return fallback;

    const match = allowed.find((candidate) => candidate === value);
    if (match === undefined) {
      this.problems.push(
        `${name} must be one of ${allowed.join(', ')}, got "${value}"`,
      );
      return fallback;
    }

    return match;
  }

  /** A comma-separated list of whole numbers: `1000,5000,15000`. */
  integerList(name: string, fallback: readonly number[]): readonly number[] {
    const value = this.raw(name);
    if (value === undefined) return fallback;

    const parts = value.split(',').map((part) => part.trim());
    if (!parts.every((part) => /^\d+$/.test(part))) {
      this.problems.push(
        `${name} must be a comma-separated list of whole numbers, got "${value}"`,
      );
      return fallback;
    }

    return parts.map(Number);
  }

  /** A comma-separated list of `keyId=secret` pairs. */
  keyList(name: string, fallback: string): Readonly<Record<string, string>> {
    const value = this.raw(name) ?? fallback;
    const keys: Record<string, string> = {};

    for (const pair of value.split(',')) {
      const separator = pair.indexOf('=');
      const keyId = pair.slice(0, separator).trim();
      const secret = pair.slice(separator + 1).trim();

      if (separator < 1 || keyId === '' || secret === '') {
        this.problems.push(
          `${name} must be a comma-separated list of keyId=secret, got "${value}"`,
        );
        return {};
      }

      keys[keyId] = secret;
    }

    return keys;
  }

  timeZone(name: string, fallback: string): string {
    const value = this.raw(name) ?? fallback;

    try {
      new Intl.DateTimeFormat('en-CA', { timeZone: value });
      return value;
    } catch {
      this.problems.push(
        `${name} must be a valid IANA time zone, got "${value}"`,
      );
      return fallback;
    }
  }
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
    const port =
      raw === undefined || raw === '' ? definition.defaultPort : parsePort(raw);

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
