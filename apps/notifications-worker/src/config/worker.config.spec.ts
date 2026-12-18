import {
  DEFAULT_MAX_RETRIES,
  DEFAULT_PREFETCH,
  DEFAULT_RETRY_DELAYS_MS,
  DEFAULT_WORKER_PORT,
  parseRetryDelaysMs,
  readWorkerConfig,
  validateWorkerEnv,
} from './worker.config.js';

describe('worker configuration', () => {
  it('uses the Issue #72 defaults when optional variables are omitted', () => {
    expect(readWorkerConfig({})).toEqual({
      port: DEFAULT_WORKER_PORT,
      prefetch: DEFAULT_PREFETCH,
      maxRetries: DEFAULT_MAX_RETRIES,
      retryDelaysMs: [...DEFAULT_RETRY_DELAYS_MS],
    });
  });

  it('parses valid port, prefetch, retry count, and retry delays', () => {
    expect(
      readWorkerConfig({
        NOTIFICATIONS_WORKER_PORT: '3010',
        NOTIFICATIONS_PREFETCH: '2',
        NOTIFICATIONS_MAX_RETRIES: '3',
        NOTIFICATIONS_RETRY_DELAYS_MS: '1000,2000,3000',
      }),
    ).toEqual({
      port: 3010,
      prefetch: 2,
      maxRetries: 3,
      retryDelaysMs: [1000, 2000, 3000],
    });
  });

  it('requires exactly maxRetries positive integer delays', () => {
    expect(() => parseRetryDelaysMs('100,200', 3)).toThrow(
      /expected exactly 3/,
    );
    expect(() => parseRetryDelaysMs('100,200,300,400', 3)).toThrow(
      /expected exactly 3/,
    );
    expect(() => parseRetryDelaysMs('100,0,300', 3)).toThrow(
      /positive integer/,
    );
    expect(() => parseRetryDelaysMs('100,abc,300', 3)).toThrow(
      /positive integer/,
    );
    expect(() => parseRetryDelaysMs('100,1.5,300', 3)).toThrow(
      /positive integer/,
    );
    expect(parseRetryDelaysMs(undefined, 0)).toEqual([]);
    expect(() => parseRetryDelaysMs('100', 0)).toThrow(/no delays/);
    expect(() => readWorkerConfig({ NOTIFICATIONS_MAX_RETRIES: '-1' })).toThrow(
      /NOTIFICATIONS_MAX_RETRIES/,
    );
    expect(() =>
      readWorkerConfig({ NOTIFICATIONS_RETRY_DELAYS_MS: '100,200' }),
    ).toThrow(/expected exactly 3/);
  });

  it('rejects invalid port and prefetch values', () => {
    expect(() =>
      readWorkerConfig({ NOTIFICATIONS_WORKER_PORT: '0' }),
    ).toThrow(/NOTIFICATIONS_WORKER_PORT/);
    expect(() =>
      readWorkerConfig({ NOTIFICATIONS_WORKER_PORT: '70000' }),
    ).toThrow(/NOTIFICATIONS_WORKER_PORT/);
    expect(() =>
      readWorkerConfig({ NOTIFICATIONS_PREFETCH: '0' }),
    ).toThrow(/NOTIFICATIONS_PREFETCH/);
    expect(() =>
      readWorkerConfig({ NOTIFICATIONS_PREFETCH: 'many' }),
    ).toThrow(/NOTIFICATIONS_PREFETCH/);
  });

  it('fails fast when required URLs are missing or malformed', () => {
    expect(() =>
      validateWorkerEnv({
        RABBITMQ_URL: 'amqp://guest:guest@localhost:5672',
      }),
    ).toThrow(/DATABASE_URL/);
    expect(() =>
      validateWorkerEnv({
        DATABASE_URL: 'postgres://postgres:test@localhost:5432/paylink_test',
      }),
    ).toThrow(/RABBITMQ_URL/);
    expect(() =>
      validateWorkerEnv({
        DATABASE_URL: 'not-a-url',
        RABBITMQ_URL: 'amqp://guest:guest@localhost:5672',
      }),
    ).toThrow(/DATABASE_URL/);
    expect(() =>
      validateWorkerEnv({
        DATABASE_URL: 'postgres://postgres:test@localhost:5432/paylink_test',
        RABBITMQ_URL: 'http://localhost:5672',
      }),
    ).toThrow(/RABBITMQ_URL/);
    expect(
      validateWorkerEnv({
        DATABASE_URL: 'postgres://postgres:test@localhost:5432/paylink_test',
        RABBITMQ_URL: 'amqp://guest:guest@localhost:5672',
        NOTIFICATIONS_RETRY_DELAYS_MS: '100,200,300',
      }),
    ).toMatchObject({
      DATABASE_URL: 'postgres://postgres:test@localhost:5432/paylink_test',
      RABBITMQ_URL: 'amqp://guest:guest@localhost:5672',
    });
  });

  it('validates the SMS failure mode as part of worker env validation', () => {
    expect(() =>
      validateWorkerEnv({
        DATABASE_URL: 'postgres://postgres:test@localhost:5432/paylink_test',
        RABBITMQ_URL: 'amqp://guest:guest@localhost:5672',
        NOTIFICATIONS_SMS_FAILURE_MODE: 'unknown',
      }),
    ).toThrow(/NOTIFICATIONS_SMS_FAILURE_MODE/);
  });
});
