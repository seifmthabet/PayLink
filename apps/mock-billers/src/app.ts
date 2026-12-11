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
import { createElectroCoRouter } from './billers/electroco/v1-router.js';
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
  try {
    seedIfEmpty(db, cfg.seedOnStart);
    const clock = new Clock(db);
    const behaviors = new BehaviorEngine(db, () => clock.nowIso());
    const ctx: Context = {
      cfg,
      db,
      clock,
      rng: seeded(cfg.randomSeed),
      behaviors,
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
        createBillerApp(ctx, 'AQUACO', Router()),
      ],
      [
        'topupnet',
        cfg.topupnetPort,
        createBillerApp(ctx, 'TOPUPNET', Router()),
      ],
    ];
    if (cfg.netcoPort !== null) {
      entries.push([
        'netco',
        cfg.netcoPort,
        createBillerApp(ctx, 'NETCO', Router()),
      ]);
    }

    const ports: Record<string, number> = {};
    for (const [name, port, app] of entries) {
      const { server, actualPort } = await listen(app, port, cfg.bindHost);
      servers.push(server);
      ports[name] = actualPort;
    }
    return {
      db,
      ports,
      close: async () => {
        await Promise.all(servers.map(closeServer));
        db.close();
      },
    };
  } catch (error) {
    await Promise.all(servers.map(closeServer));
    db.close();
    throw error;
  }
}
