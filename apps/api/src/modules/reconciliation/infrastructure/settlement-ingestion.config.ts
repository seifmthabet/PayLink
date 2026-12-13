import type { SettlementBillerCode } from '../application/settlement-file.port.js';

export const SETTLEMENT_INGESTION_CONFIG = Symbol(
  'SETTLEMENT_INGESTION_CONFIG',
);

export const DEFAULT_SETTLEMENT_BASE_URLS: Readonly<
  Record<SettlementBillerCode, string>
> = {
  ELECTROCO: 'http://localhost:4001',
  AQUACO: 'http://localhost:4002',
  TOPUPNET: 'http://localhost:4003',
  NETCO: 'http://localhost:4004',
};

export interface SettlementIngestionConfig {
  readonly baseUrls: Readonly<Record<SettlementBillerCode, string>>;
  readonly timeoutMs: number;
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
    baseUrls: {
      ELECTROCO: readBaseUrl(
        env.ELECTROCO_BASE_URL,
        DEFAULT_SETTLEMENT_BASE_URLS.ELECTROCO,
        'ELECTROCO_BASE_URL',
      ),
      AQUACO: readBaseUrl(
        env.AQUACO_BASE_URL,
        DEFAULT_SETTLEMENT_BASE_URLS.AQUACO,
        'AQUACO_BASE_URL',
      ),
      TOPUPNET: readBaseUrl(
        env.TOPUPNET_BASE_URL,
        DEFAULT_SETTLEMENT_BASE_URLS.TOPUPNET,
        'TOPUPNET_BASE_URL',
      ),
      NETCO: readBaseUrl(
        env.NETCO_BASE_URL,
        DEFAULT_SETTLEMENT_BASE_URLS.NETCO,
        'NETCO_BASE_URL',
      ),
    },
    timeoutMs: readInteger(
      env.SETTLEMENT_INGESTION_TIMEOUT_MS,
      10_000,
      1,
      120_000,
      'SETTLEMENT_INGESTION_TIMEOUT_MS',
    ),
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

function readBaseUrl(
  raw: string | undefined,
  fallback: string,
  name: string,
): string {
  const value = raw?.trim() || fallback;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an http or https URL, got "${value}"`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${name} must be an http or https URL, got "${value}"`);
  }
  return value.replace(/\/+$/, '');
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
