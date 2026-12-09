import { BILLER_DEFINITIONS } from './billers/index.js';
import { resolveHost, resolveListeners } from './config.js';
import { startBillerListener, type RunningListener } from './server.js';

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
