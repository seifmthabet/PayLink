import { registerAs } from '@nestjs/config';

const DEFAULT_PREFETCH = 10;
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_RETRY_DELAY_MS = 1000;
const DEFAULT_MAX_RETRY_DELAY_MS = 30_000;

function positiveInteger(raw: string | undefined, fallback: number): number {
  if (!raw || raw.trim().length === 0) {
    return fallback;
  }
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function nonNegativeInteger(raw: string | undefined, fallback: number): number {
  if (!raw || raw.trim().length === 0) {
    return fallback;
  }
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

export interface RabbitMqConfig {
  url?: string;
  prefetch: number;
  maxRetries: number;
  retryDelayMs: number;
  maxRetryDelayMs: number;
}

export const rabbitmqConfig = registerAs('rabbitmq', (): RabbitMqConfig => {
  const raw = process.env.RABBITMQ_URL?.trim();
  return {
    url: raw && raw.length > 0 ? raw : undefined,
    prefetch: positiveInteger(process.env.RABBITMQ_PREFETCH, DEFAULT_PREFETCH),
    maxRetries: nonNegativeInteger(
      process.env.RABBITMQ_CONSUMER_MAX_RETRIES,
      DEFAULT_MAX_RETRIES,
    ),
    retryDelayMs: positiveInteger(
      process.env.RABBITMQ_CONSUMER_RETRY_DELAY_MS,
      DEFAULT_RETRY_DELAY_MS,
    ),
    maxRetryDelayMs: positiveInteger(
      process.env.RABBITMQ_CONSUMER_MAX_RETRY_DELAY_MS,
      DEFAULT_MAX_RETRY_DELAY_MS,
    ),
  };
});
