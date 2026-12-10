import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Clock } from '../src/core/clock.js';
import { openDatabase, type Db } from '../src/db/connection.js';

const databases: Db[] = [];
let directory: string | undefined;

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  if (directory !== undefined) {
    rmSync(directory, { recursive: true, force: true });
    directory = undefined;
  }
});

describe('shared mock clock', () => {
  it('propagates clock changes between independent SQLite connections', () => {
    directory = mkdtempSync(join(tmpdir(), 'mock-billers-clock-'));
    const path = join(directory, 'state.sqlite');
    const firstDb = openDatabase(path);
    const secondDb = openDatabase(path);
    databases.push(firstDb, secondDb);
    const first = new Clock(firstDb);
    const second = new Clock(secondDb);

    first.freeze(new Date('2026-12-01T10:00:00.000Z'));
    expect(second.now().toISOString()).toBe('2026-12-01T10:00:00.000Z');

    second.setOffsetSeconds(60);
    expect(first.state()).toEqual({ offsetSeconds: 60, frozenAt: null });

    first.reset();
    expect(second.state()).toEqual({ offsetSeconds: 0, frozenAt: null });
  });
});
