import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ConfigError, loadConfig } from './config.js';
import { openDatabase } from './db/connection.js';
import { seedIfEmpty } from './seed.js';
import { BILLER_DEFINITIONS } from './billers/index.js';
import { resolveHost, resolveListeners } from './config.js';
import { startBillerListener, type RunningListener } from './server.js';

type WorkerRole = 'control' | 'electroco' | 'aquaco' | 'topupnet' | 'netco';

const log = (message: string): void => {
  console.log(`${new Date().toISOString()} ${message}`);
};

const host = resolveHost();
const configs = resolveListeners(BILLER_DEFINITIONS);
const running: RunningListener[] = [];

async function stopAll(): Promise<void> {
  await Promise.all(running.map((listener) => listener.close()));
}

try {
  for (const { definition, port } of configs) {
    running.push(await startBillerListener(definition, port, { host, log }));
    log(`[${definition.code}] listening on ${host}:${port}`);
  }
} catch (error) {
  console.error('Could not start the mock billers:', error);
  await stopAll();
  process.exit(1);
}

let stopping = false;

function shutdown(signal: string): void {
  if (stopping) return;
  stopping = true;
  log(`${signal} received, stopping the mock billers`);

  void stopAll().then(() => process.exit(0));
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

async function main(): Promise<void> {
  const config = loadConfig();
  if (config.dbPath === ':memory:') {
    throw new Error(
      'DB_PATH=:memory: cannot be shared across biller processes; use a file-backed SQLite path',
    );
  }

  const db = openDatabase(config.dbPath);
  try {
    seedIfEmpty(db, config.seedOnStart);
  } finally {
    db.close();
  }

  const roles: WorkerRole[] = [
    'control',
    'electroco',
    'aquaco',
    'topupnet',
    ...(config.netcoPort === null ? [] : ['netco' as const]),
  ];
  const workerPath = fileURLToPath(new URL('./worker.js', import.meta.url));
  const children: ChildProcess[] = [];
  let shuttingDown = false;

  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    process.stdout.write(
      `${JSON.stringify({ event: 'mock-billers-stopping', signal })}\n`,
    );
    for (const child of children) child.kill('SIGTERM');
    const forceTimer = setTimeout(() => {
      for (const child of children) {
        if (child.exitCode === null) child.kill('SIGKILL');
      }
    }, 5000);
    forceTimer.unref();
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  for (const role of roles) {
    const child = spawn(process.execPath, [workerPath], {
      env: { ...process.env, MOCK_BILLER_ROLE: role },
      stdio: 'inherit',
    });
    children.push(child);
    child.on('error', (error) => {
      process.stderr.write(
        `${JSON.stringify({
          level: 'error',
          event: 'mock-biller-worker-error',
          role,
          message: error.message,
        })}\n`,
      );
      process.exitCode = 1;
    });
    child.on('exit', (code, signal) => {
      if (shuttingDown) return;
      process.exitCode = 1;
      process.stderr.write(
        `${JSON.stringify({
          level: 'error',
          event: 'mock-biller-worker-exited',
          role,
          code,
          signal,
        })}\n`,
      );
    });
  }

  process.stdout.write(
    `${JSON.stringify({
      event: 'mock-billers-supervisor-started',
      pid: process.pid,
      workers: roles,
    })}\n`,
  );
}

void main().catch((error: unknown) => {
  process.stderr.write(
    `${JSON.stringify({
      level: 'error',
      message: error instanceof Error ? error.message : String(error),
      ...(error instanceof ConfigError ? { problems: error.problems } : {}),
    })}\n`,
  );
  process.exitCode = 1;
});
