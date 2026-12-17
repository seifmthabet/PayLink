import { registerAs } from '@nestjs/config';

const DEFAULT_DELAYS_SECONDS = [60, 300, 900] as const;
const EXPECTED_ATTEMPTS = 3;

function parseDelays(raw: string | undefined): number[] {
  if (!raw || raw.trim().length === 0) {
    return [...DEFAULT_DELAYS_SECONDS];
  }

  const values = raw.split(',').map((value) => Number(value.trim()));
  if (
    values.length !== EXPECTED_ATTEMPTS ||
    values.some((value) => !Number.isInteger(value) || value <= 0) ||
    new Set(values).size !== values.length
  ) {
    throw new Error(
      'PAYMENT_REQUERY_DELAYS_SECONDS must contain exactly three distinct positive integers, for example "60,300,900"',
    );
  }

  return values;
}

export interface PaymentRequeryConfig {
  /** Delay before each re-query attempt, in seconds, in attempt order. */
  readonly delaysSeconds: readonly number[];
  /** The same delays converted for RabbitMQ `x-message-ttl`. */
  readonly delaysMs: readonly number[];
}

export const paymentRequeryConfig = registerAs(
  'paymentRequery',
  (): PaymentRequeryConfig => {
    const delaysSeconds = parseDelays(
      process.env.PAYMENT_REQUERY_DELAYS_SECONDS,
    );

    return {
      delaysSeconds,
      delaysMs: delaysSeconds.map((seconds) => seconds * 1000),
    };
  },
);
