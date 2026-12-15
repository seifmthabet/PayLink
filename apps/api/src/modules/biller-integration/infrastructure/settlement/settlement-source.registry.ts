import {
  SettlementSourceRegistry,
  type SettlementSourcePort,
} from '../../application/settlement-source.port.js';
import { AquaCoSettlementSource } from '../aquaco/aquaco-settlement.source.js';
import { readAquaCoConfig } from '../aquaco/aquaco.config.js';
import { ElectroCoSettlementSource } from '../electroco/electroco-settlement.source.js';
import { readElectroCoConfig } from '../electroco/electroco.config.js';
import { NetCoSettlementSource } from '../netco/netco-settlement.source.js';
import { readNetCoConfig } from '../netco/netco.config.js';
import { TopUpNetSettlementSource } from '../topupnet/topupnet-settlement.source.js';
import { readTopUpNetConfig } from '../topupnet/topupnet.config.js';

export function createSettlementSourceRegistry(
  env: Readonly<Record<string, string | undefined>> = process.env,
): SettlementSourceRegistry {
  const settlementTimeout = readLegacySettlementTimeout(env);
  const electroConfig = readElectroCoConfig(env);
  const aquaConfig = readAquaCoConfig(env);
  const topUpConfig = readTopUpNetConfig(env);
  const netCoConfig = readNetCoConfig(env);

  const sources: SettlementSourcePort[] = [
    new ElectroCoSettlementSource({
      baseUrl: electroConfig.baseUrl,
      timeoutMs:
        explicitTimeout(env.ELECTROCO_TIMEOUT_MS) ??
        settlementTimeout ??
        electroConfig.timeoutMs,
    }),
    new AquaCoSettlementSource({
      baseUrl: aquaConfig.baseUrl,
      timeoutMs:
        explicitTimeout(env.AQUACO_TIMEOUT_MS) ??
        settlementTimeout ??
        aquaConfig.timeoutMs,
    }),
    new TopUpNetSettlementSource({
      baseUrl: topUpConfig.baseUrl,
      timeoutMs:
        explicitTimeout(env.TOPUPNET_TIMEOUT_MS) ??
        settlementTimeout ??
        topUpConfig.timeoutMs,
    }),
    new NetCoSettlementSource({
      baseUrl: netCoConfig.baseUrl,
      timeoutMs:
        explicitTimeout(env.NETCO_TIMEOUT_MS) ??
        settlementTimeout ??
        netCoConfig.timeoutMs,
    }),
  ];
  return new SettlementSourceRegistry(sources);
}

function explicitTimeout(raw: string | undefined): number | undefined {
  const value = raw?.trim();
  return value ? Number(value) : undefined;
}

function readLegacySettlementTimeout(
  env: Readonly<Record<string, string | undefined>>,
): number | undefined {
  const raw = env.SETTLEMENT_INGESTION_TIMEOUT_MS?.trim();
  if (!raw) return undefined;
  const value = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isInteger(value) || value < 1 || value > 120_000) {
    throw new Error(
      'SETTLEMENT_INGESTION_TIMEOUT_MS must be an integer from 1 to 120000',
    );
  }
  return value;
}
