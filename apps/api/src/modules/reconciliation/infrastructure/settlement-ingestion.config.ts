export const SETTLEMENT_INGESTION_CONFIG = Symbol(
  'SETTLEMENT_INGESTION_CONFIG',
);

export interface SettlementIngestionConfig {
  readonly pollIntervalMs: number;
  readonly timeZone: string;
}

export function readSettlementIngestionConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): SettlementIngestionConfig {
  const timeZone = env.TZ_BUSINESS?.trim() || 'Africa/Cairo';
  try {
    new Intl.DateTimeFormat('en', { timeZone }).format();
  } catch {
    throw new Error(
      `TZ_BUSINESS must be a valid IANA time zone, got "${timeZone}"`,
    );
  }

  return {
    pollIntervalMs: readInteger(
      env.SETTLEMENT_INGESTION_POLL_INTERVAL_MS,
      60_000,
      1_000,
      3_600_000,
      'SETTLEMENT_INGESTION_POLL_INTERVAL_MS',
    ),
    timeZone,
  };
}

function readInteger(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
  name: string,
): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}`);
  }
  return value;
}
