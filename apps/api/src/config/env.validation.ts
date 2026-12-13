export type NodeEnv = 'development' | 'production' | 'test';

export interface ValidatedEnv {
  NODE_ENV: NodeEnv;
  PORT: number;
  DATABASE_URL: string;
  JWT_SECRET: string;
  JWT_EXPIRES_IN: string;
  JWT_ISSUER?: string;
  JWT_AUDIENCE?: string;
  OBSERVE_APP_KEY: string;
  OBSERVE_APP_SECRET: string;
  TOPUPNET_CALLBACK_SECRET: string;
  RABBITMQ_URL?: string;
}

const VALID_NODE_ENVS: readonly NodeEnv[] = [
  'development',
  'production',
  'test',
];

function readOptionalNonEmptyString(
  raw: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = raw[key];
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readRequiredString(raw: Record<string, unknown>, key: string): string {
  const value = readOptionalNonEmptyString(raw, key);
  if (!value) {
    throw new Error(`Missing required environment variable "${key}"`);
  }
  return value;
}

export function validateEnv(config: Record<string, unknown>): ValidatedEnv {
  const rawNodeEnv =
    readOptionalNonEmptyString(config, 'NODE_ENV') ?? 'development';
  if (!(VALID_NODE_ENVS as readonly string[]).includes(rawNodeEnv)) {
    throw new Error(
      `Invalid NODE_ENV "${rawNodeEnv}". Expected one of: ${VALID_NODE_ENVS.join(', ')}`,
    );
  }

  const rawPort = config.PORT;
  const port =
    rawPort === undefined || rawPort === ''
      ? 3000
      : Number(typeof rawPort === 'string' ? rawPort.trim() : rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(
      `Invalid PORT "${String(rawPort)}". Expected an integer between 1 and 65535.`,
    );
  }

  const databaseUrl = readRequiredString(config, 'DATABASE_URL');
  const jwtSecret = readRequiredString(config, 'JWT_SECRET');
  if (Buffer.byteLength(jwtSecret, 'utf8') < 32) {
    throw new Error(
      'Invalid JWT_SECRET: HS256 requires a secret of at least 32 bytes.',
    );
  }

  const jwtExpiresIn =
    readOptionalNonEmptyString(config, 'JWT_EXPIRES_IN') ?? '15m';
  const jwtIssuer = readOptionalNonEmptyString(config, 'JWT_ISSUER');
  const jwtAudience = readOptionalNonEmptyString(config, 'JWT_AUDIENCE');

  const observeAppKey =
    readOptionalNonEmptyString(config, 'OBSERVE_APP_KEY') ?? 'YOUR_APP_KEY';
  const observeAppSecret =
    readOptionalNonEmptyString(config, 'OBSERVE_APP_SECRET') ??
    'YOUR_APP_SECRET';
  const topupnetCallbackSecret =
    readOptionalNonEmptyString(config, 'TOPUPNET_CALLBACK_SECRET') ??
    'test-secret-topupnet-callback';
  if (
    rawNodeEnv === 'production' &&
    Buffer.byteLength(topupnetCallbackSecret, 'utf8') < 32
  ) {
    throw new Error(
      'Invalid TOPUPNET_CALLBACK_SECRET: production requires at least 32 bytes.',
    );
  }
  // Optional: when omitted, MessagingModule falls back to in-memory implementations.
  // Reserved for the messaging module; optional until RabbitMQ is wired in.
  const rabbitmqUrl = readOptionalNonEmptyString(config, 'RABBITMQ_URL');

  return {
    NODE_ENV: rawNodeEnv as NodeEnv,
    PORT: port,
    DATABASE_URL: databaseUrl,
    JWT_SECRET: jwtSecret,
    JWT_EXPIRES_IN: jwtExpiresIn,
    ...(jwtIssuer ? { JWT_ISSUER: jwtIssuer } : {}),
    ...(jwtAudience ? { JWT_AUDIENCE: jwtAudience } : {}),
    OBSERVE_APP_KEY: observeAppKey,
    OBSERVE_APP_SECRET: observeAppSecret,
    TOPUPNET_CALLBACK_SECRET: topupnetCallbackSecret,
    ...(rabbitmqUrl ? { RABBITMQ_URL: rabbitmqUrl } : {}),
  };
}
