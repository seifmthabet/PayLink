import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const blockMs = readPositiveInteger('ISOLATION_BLOCK_MS', 1500);
const peerLimitMs = readPositiveInteger('ISOLATION_PEER_LIMIT_MS', 500);
const requestTimeoutMs = readPositiveInteger(
  'ISOLATION_REQUEST_TIMEOUT_MS',
  10000,
);
if (peerLimitMs >= blockMs || requestTimeoutMs <= blockMs) {
  throw new Error(
    'Require ISOLATION_PEER_LIMIT_MS < ISOLATION_BLOCK_MS < ISOLATION_REQUEST_TIMEOUT_MS',
  );
}

const controlUrl = baseUrl(
  process.env.MOCK_CONTROL_URL ?? 'http://127.0.0.1:4000',
);
const controlToken = process.env.CONTROL_TOKEN;

const billers = [
  {
    code: 'ELECTROCO',
    baseUrl: baseUrl(process.env.ELECTROCO_BASE_URL ?? 'http://127.0.0.1:4001'),
    operation: 'inquiry',
    match: { account_ref: '10000001' },
    path: '/v1/bills?meter=10000001',
    expectedStatus: 200,
    init: {},
  },
  {
    code: 'AQUACO',
    baseUrl: baseUrl(process.env.AQUACO_BASE_URL ?? 'http://127.0.0.1:4002'),
    operation: 'inquiry',
    match: { account_ref: 'WA-100245' },
    path: '/ws',
    expectedStatus: 200,
    init: {
      method: 'POST',
      headers: { 'content-type': 'text/xml' },
      body: '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><GetBillRequest xmlns="urn:aquaco:billing:v1"><AccountNumber>WA-100245</AccountNumber></GetBillRequest></soap:Body></soap:Envelope>',
    },
  },
  {
    code: 'TOPUPNET',
    baseUrl: baseUrl(process.env.TOPUPNET_BASE_URL ?? 'http://127.0.0.1:4003'),
    operation: 'status',
    match: { reference: `isolation-${randomUUID()}` },
    path: null,
    expectedStatus: 404,
    init: {},
  },
  {
    code: 'NETCO',
    baseUrl: baseUrl(process.env.NETCO_BASE_URL ?? 'http://127.0.0.1:4004'),
    operation: 'status',
    match: { reference: `isolation-${randomUUID()}` },
    path: null,
    expectedStatus: 404,
    init: {},
  },
];

billers[2].path = `/v1/topups/${billers[2].match.reference}`;
billers[3].path = `/v1/batches/${billers[3].match.reference}/result`;

const health = await Promise.all(billers.map(readHealth));
const processIds = health.map((result) => result.process_id);
const isolatedProcessIds = new Set(processIds).size === billers.length;
const rounds = [];
for (const target of billers) {
  rounds.push(await runRound(target));
}

const passedRounds = rounds.filter((round) => round.passed).length;
const blockedPeers = rounds.flatMap((round) => round.blockedPeers);
const report = {
  analysis:
    passedRounds === rounds.length && isolatedProcessIds
      ? 'Each biller has its own process, and blocking one biller event loop did not block peer requests.'
      : 'Isolation check failed; inspect process IDs, blocked targets, and peers below.',
  passed: passedRounds === rounds.length && isolatedProcessIds,
  configuration: { blockMs, peerLimitMs, requestTimeoutMs },
  health,
  isolatedProcessIds,
  rounds,
  blockedPeers,
};

console.table(
  rounds.map((round) => ({
    delayedBiller: round.delayedBiller,
    targetLatencyMs: round.targetLatencyMs,
    blockingObserved: round.blockingObserved,
    slowestPeerMs: round.slowestPeerMs,
    blockedPeers:
      round.blockedPeers.map((peer) => peer.biller).join(', ') || '-',
    passed: round.passed,
  })),
);
console.log(JSON.stringify(report, null, 2));
if (!report.passed) process.exitCode = 1;

async function runRound(target) {
  const behavior = {
    biller: target.code,
    operation: target.operation,
    ...target.match,
    block_event_loop_ms: blockMs,
    delay_mode: 'after',
    remaining: 1,
  };
  const behaviorResult = await controlRequest('/__control/behaviors', {
    method: 'POST',
    body: JSON.stringify(behavior),
  });
  const behaviorId = behaviorResult?.id;
  if (!Number.isSafeInteger(behaviorId)) {
    throw new Error(
      `Control API did not return a behavior id for ${target.code}`,
    );
  }

  let results;
  let cleanupError;
  try {
    const targetRequest = timedRequest(target);
    await new Promise((resolve) => setTimeout(resolve, 25));
    const peerRequests = billers
      .filter((biller) => biller.code !== target.code)
      .map(timedRequest);
    results = await Promise.all([targetRequest, ...peerRequests]);
  } finally {
    try {
      await controlRequest(`/__control/behaviors/${behaviorId}`, {
        method: 'DELETE',
      });
    } catch (error) {
      cleanupError = error instanceof Error ? error.message : String(error);
    }
  }

  const targetResult = results.find((result) => result.biller === target.code);
  const peerResults = results.filter((result) => result.biller !== target.code);
  const blockingObserved =
    targetResult !== undefined &&
    targetResult.durationMs >= blockMs * 0.8 &&
    targetResult.status === target.expectedStatus;
  const blockedPeers = peerResults
    .filter(
      (result) =>
        result.error !== undefined ||
        result.durationMs > peerLimitMs ||
        result.status !==
          billers.find((biller) => biller.code === result.biller)
            .expectedStatus,
    )
    .map((result) => ({
      biller: result.biller,
      durationMs: result.durationMs,
      status: result.status,
      error: result.error,
    }));
  const slowestPeerMs = Math.max(
    ...peerResults.map((result) => result.durationMs),
  );

  return {
    delayedBiller: target.code,
    targetLatencyMs: targetResult?.durationMs ?? null,
    blockingObserved,
    slowestPeerMs,
    requests: results,
    blockedPeers,
    cleanupError,
    passed:
      blockingObserved &&
      blockedPeers.length === 0 &&
      cleanupError === undefined,
  };
}

async function readHealth(biller) {
  const response = await fetch(`${biller.baseUrl}/health`, {
    signal: AbortSignal.timeout(requestTimeoutMs),
  });
  if (!response.ok) {
    throw new Error(`${biller.code} health check returned ${response.status}`);
  }
  const body = await response.json();
  if (body.biller !== biller.code || !Number.isSafeInteger(body.process_id)) {
    throw new Error(`${biller.code} health response is missing its process id`);
  }
  return { biller: biller.code, process_id: body.process_id };
}

async function timedRequest(biller) {
  const startedAt = performance.now();
  try {
    const response = await fetch(`${biller.baseUrl}${biller.path}`, {
      ...biller.init,
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
    await response.arrayBuffer();
    return {
      biller: biller.code,
      status: response.status,
      durationMs: elapsedMs(startedAt),
    };
  } catch (error) {
    return {
      biller: biller.code,
      status: null,
      durationMs: elapsedMs(startedAt),
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function controlRequest(path, init) {
  const headers = { 'content-type': 'application/json' };
  if (controlToken !== undefined) headers['X-Control-Token'] = controlToken;
  const response = await fetch(`${controlUrl}${path}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(requestTimeoutMs),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `Control API ${path} failed with ${response.status}: ${body}`,
    );
  }
  if (response.status === 204) return null;
  return response.json();
}

function baseUrl(value) {
  return value.replace(/\/+$/, '');
}

function elapsedMs(startedAt) {
  return Math.round((performance.now() - startedAt) * 100) / 100;
}

function readPositiveInteger(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive whole number`);
  }
  return value;
}
