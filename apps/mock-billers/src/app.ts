import type { Server } from 'node:http';
import { Router, type Express } from 'express';
import { loadConfig, type Config } from './config.js';
import { createBillerApp, createControlApp } from './core/app.js';
import { Clock } from './core/clock.js';
import { seeded } from './core/rng.js';
import type { Context } from './core/types.js';
import { openDatabase, type Db } from './db/connection.js';
import { seedIfEmpty } from './seed.js';
import { BehaviorEngine } from './behaviors/engine.js';
import { CallbackScheduler } from './callbacks/scheduler.js';
import { createElectroCoRouter } from './billers/electroco/router.js';
import { createAquaCoRouter } from './billers/aquaco/router.js';
import { createTopUpNetRouter } from './billers/topupnet/router.js';
import { createNetCoRouter } from './billers/netco/router.js';
import { createControlRouter } from './control/router.js';
import { closeServer, listen } from './core/server.js';

export interface MockBillersInstance {
  readonly db: Db;
  readonly ports: Readonly<Record<string, number>>;
  close(): Promise<void>;
}

export async function createMockBillers(
  cfg: Config = loadConfig(),
): Promise<MockBillersInstance> {
  const db = openDatabase(cfg.dbPath);
  const servers: Server[] = [];
  let scheduler: CallbackScheduler | undefined;
  try {
    seedIfEmpty(db, cfg.seedOnStart);
    const clock = new Clock(db);
    const behaviors = new BehaviorEngine(db, () => clock.nowIso());
    const callbackScheduler = new CallbackScheduler(db, cfg, clock);
    scheduler = callbackScheduler;
    const ctx: Context = {
      cfg,
      db,
      clock,
      rng: seeded(cfg.randomSeed),
      behaviors,
      scheduler: callbackScheduler,
    };
    const entries: Array<[string, number, Express]> = [
      ['control', cfg.controlPort, createControlApp(createControlRouter(ctx))],
      [
        'electroco',
        cfg.electrocoPort,
        createBillerApp(ctx, 'ELECTROCO', createElectroCoRouter(ctx)),
      ],
      [
        'aquaco',
        cfg.aquacoPort,
        createBillerApp(ctx, 'AQUACO', createAquaCoRouter(ctx)),
      ],
      [
        'topupnet',
        cfg.topupnetPort,
        createBillerApp(ctx, 'TOPUPNET', createTopUpNetRouter(ctx)),
      ],
    ];
    if (cfg.netcoPort !== null) {
      entries.push([
        'netco',
        cfg.netcoPort,
        createBillerApp(ctx, 'NETCO', createNetCoRouter(ctx)),
      ]);
    }

    const ports: Record<string, number> = {};
    for (const [name, port, app] of entries) {
      const { server, actualPort } = await listen(app, port, cfg.bindHost);
      servers.push(server);
      ports[name] = actualPort;
    }
    callbackScheduler.start();

    return {
      db,
      ports,
      close: async () => {
        await scheduler?.stop();
        try {
          await Promise.all(servers.map(closeServer));
        } finally {
          db.close();
        }
      },
    };
  } catch (error) {
    await scheduler?.stop();
    try {
      await Promise.all(servers.map(closeServer));
    } finally {
      db.close();
    }
    throw error;
  }
}
