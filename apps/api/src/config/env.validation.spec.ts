import { randomBytes } from 'node:crypto';
import { validateEnv } from './env.validation.js';

describe('validateEnv', () => {
  const validBase = () => ({
    DATABASE_URL: 'postgres://postgres:dev@localhost:5432/paylink',
    JWT_SECRET: randomBytes(32).toString('hex'),
  });

  it('applies defaults for optional values when required values are valid', () => {
    const base = validBase();
    const result = validateEnv(base);

    expect(result).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL: base.DATABASE_URL,
      JWT_SECRET: base.JWT_SECRET,
      JWT_EXPIRES_IN: '15m',
      OBSERVE_APP_KEY: 'YOUR_APP_KEY',
      OBSERVE_APP_SECRET: 'YOUR_APP_SECRET',
      TOPUPNET_CALLBACK_SECRET: 'test-secret-topupnet-callback',
    });
  });

  it('passes the optional RABBITMQ_URL through when provided', () => {
    const base = validBase();

    expect(
      validateEnv({ ...base, RABBITMQ_URL: 'amqp://localhost:5672' })
        .RABBITMQ_URL,
    ).toBe('amqp://localhost:5672');
    expect(validateEnv(base).RABBITMQ_URL).toBeUndefined();
  });

  it('rejects missing DATABASE_URL, missing JWT_SECRET, short JWT_SECRET, and invalid PORT', () => {
    expect(() =>
      validateEnv({ JWT_SECRET: randomBytes(32).toString('hex') }),
    ).toThrow('Missing required environment variable "DATABASE_URL"');

    expect(() =>
      validateEnv({
        DATABASE_URL: 'postgres://postgres:dev@localhost:5432/paylink',
      }),
    ).toThrow('Missing required environment variable "JWT_SECRET"');

    expect(() =>
      validateEnv({
        DATABASE_URL: 'postgres://postgres:dev@localhost:5432/paylink',
        JWT_SECRET: 'too-short',
      }),
    ).toThrow('HS256 requires a secret of at least 32 bytes');

    expect(() =>
      validateEnv({
        ...validBase(),
        PORT: 'not-a-port',
      }),
    ).toThrow('Invalid PORT');
  });

  it('requires a strong TopUpNet callback secret in production', () => {
    expect(() =>
      validateEnv({
        ...validBase(),
        NODE_ENV: 'production',
      }),
    ).toThrow('production requires at least 32 bytes');

    expect(
      validateEnv({
        ...validBase(),
        NODE_ENV: 'production',
        TOPUPNET_CALLBACK_SECRET: randomBytes(32).toString('hex'),
      }).TOPUPNET_CALLBACK_SECRET,
    ).toHaveLength(64);
  });
});
