import type { Express } from 'express';
import { loadConfig } from './config.js';
import { CallbackScheduler } from './callbacks/scheduler.js';
import { BehaviorEngine } from './behaviors/engine.js';
import { createAquaCoRouter } from './billers/aquaco/router.js';
import { createElectroCoRouter } from './billers/electroco/router.js';
import { createNetCoRouter } from './billers/netco/router.js';
import { createTopUpNetRouter } from './billers/topupnet/router.js';
import { createBillerApp, createControlApp } from './core/app.js';
import { Clock } from './core/clock.js';
import { seeded } from './core/rng.js';
import { closeServer, listen } from './core/server.js';
import type { Context } from './core/types.js';
import { openDatabase } from './db/connection.js';
import { createControlRouter } from './control/router.js';

const ROLES = ['control', 'electroco', 'aquaco', 'topupnet', 'netco'] as const;
type WorkerRole = (typeof ROLES)[number];

async function main(): Promise<void> {
  const role = readRole(process.env.MOCK_BILLER_ROLE);
  const config = loadConfig();
  if (role === 'netco' && config.netcoPort === null) {
    throw new Error('MOCK_BILLER_ROLE=netco requires NETCO_PORT to be enabled');
  }

  const db = openDatabase(config.dbPath);
  let server: Awaited<ReturnType<typeof listen>>['server'] | undefined;
  const clock = new Clock(db);
  const scheduler = new CallbackScheduler(db, config, clock);
  try {
    const context: Context = {
      cfg: config,
      db,
      clock,
      rng: seeded(config.randomSeed),
      behaviors: new BehaviorEngine(db, () => clock.nowIso()),
      scheduler,
    };
    const { app, port } = createWorkerApp(context, role);
    const listening = await listen(app, port, config.bindHost);
    server = listening.server;
    if (role === 'topupnet') scheduler.start();

    process.stdout.write(
      `${JSON.stringify({
        event: 'mock-biller-worker-started',
        role,
        pid: process.pid,
        port: listening.actualPort,
      })}\n`,
    );

    let closing: Promise<void> | undefined;
    const shutdown = (signal: string): void => {
      closing ??= (async () => {
        process.stdout.write(
          `${JSON.stringify({
            event: 'mock-biller-worker-stopping',
            role,
            signal,
          })}\n`,
        );
        try {
          await scheduler.stop();
          if (server !== undefined) await closeServer(server);
        } finally {
          db.close();
        }
      })();
      void closing.catch((error: unknown) => {
        process.stderr.write(
          `${JSON.stringify({
            level: 'error',
            role,
            message: error instanceof Error ? error.message : String(error),
          })}\n`,
        );
        process.exitCode = 1;
      });
    };
    process.once('SIGINT', () => shutdown('SIGINT'));
    process.once('SIGTERM', () => shutdown('SIGTERM'));
  } catch (error) {
    await scheduler.stop();
    if (server !== undefined) await closeServer(server);
    db.close();
    throw error;
  }
}

function createWorkerApp(
  context: Context,
  role: WorkerRole,
): { app: Express; port: number } {
  switch (role) {
    case 'control':
      return {
        app: createControlApp(createControlRouter(context)),
        port: context.cfg.controlPort,
      };
    case 'electroco':
      return {
        app: createBillerApp(
          context,
          'ELECTROCO',
          createElectroCoRouter(context),
        ),
        port: context.cfg.electrocoPort,
      };
    case 'aquaco':
      return {
        app: createBillerApp(context, 'AQUACO', createAquaCoRouter(context)),
        port: context.cfg.aquacoPort,
      };
    case 'topupnet':
      return {
        app: createBillerApp(
          context,
          'TOPUPNET',
          createTopUpNetRouter(context),
        ),
        port: context.cfg.topupnetPort,
      };
    case 'netco':
      if (context.cfg.netcoPort === null)
        throw new Error('NETCO_PORT is disabled');
      return {
        app: createBillerApp(context, 'NETCO', createNetCoRouter(context)),
        port: context.cfg.netcoPort,
      };
  }
}

function readRole(value: string | undefined): WorkerRole {
  if (ROLES.includes(value as WorkerRole)) return value as WorkerRole;
  throw new Error(`MOCK_BILLER_ROLE must be one of ${ROLES.join(', ')}`);
}

void main().catch((error: unknown) => {
  process.stderr.write(
    `${JSON.stringify({
      level: 'error',
      role: process.env.MOCK_BILLER_ROLE,
      message: error instanceof Error ? error.message : String(error),
    })}\n`,
  );
  process.exitCode = 1;
});
