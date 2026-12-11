import { afterEach, describe, expect, it } from 'vitest';
import { BILLER_DEFINITIONS } from '../src/billers/index.js';
import { startBillerListener, type RunningListener } from '../src/server.js';

const running: RunningListener[] = [];

/** Port 0 asks the OS for a free port, so tests never collide with a real mock. */
async function start(definition = BILLER_DEFINITIONS[0]!, port = 0): Promise<RunningListener> {
  const listener = await startBillerListener(definition, port, { host: '127.0.0.1' });
  running.push(listener);
  return listener;
}

const url = (listener: RunningListener, path: string): string =>
  `http://127.0.0.1:${listener.port}${path}`;

afterEach(async () => {
  await Promise.all(running.splice(0).map((listener) => listener.close()));
});

describe('startBillerListener', () => {
  it('starts one listener per biller, each on its own port', async () => {
    const listeners = await Promise.all(
      BILLER_DEFINITIONS.map((definition) => start(definition)),
    );

    expect(new Set(listeners.map((listener) => listener.port)).size).toBe(
      BILLER_DEFINITIONS.length,
    );

    for (const listener of listeners) {
      const response = await fetch(url(listener, '/health'));

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        status: 'ok',
        biller: listener.code,
      });
    }
  });

  it('lets a test break one biller without touching the others', async () => {
    const [electro, aqua] = await Promise.all([
      start(BILLER_DEFINITIONS[0]),
      start(BILLER_DEFINITIONS[1]),
    ]);

    await fetch(url(electro, '/__control'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ failWith: 'SERVER_ERROR', delayMs: 250 }),
    });

    const electroControl = await (await fetch(url(electro, '/__control'))).json();
    const aquaControl = await (await fetch(url(aqua, '/__control'))).json();

    expect(electroControl).toEqual({
      delayMs: 250,
      failWith: 'SERVER_ERROR',
      duplicateCallback: false,
    });
    expect(aquaControl).toEqual({
      delayMs: 0,
      failWith: null,
      duplicateCallback: false,
    });
  });

  it('rejects when the port is already taken', async () => {
    const first = await start();

    await expect(
      startBillerListener(BILLER_DEFINITIONS[1]!, first.port, { host: '127.0.0.1' }),
    ).rejects.toMatchObject({ code: 'EADDRINUSE' });
  });

  it('frees the port when closed', async () => {
    const listener = await start();
    const { port } = listener;

    await listener.close();
    running.splice(running.indexOf(listener), 1);

    const again = await start(BILLER_DEFINITIONS[0], port);
    expect(again.port).toBe(port);
  });

  it('closes even while a slow request is still waiting', async () => {
    const listener = await start();
    await fetch(url(listener, '/__control'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delayMs: 30_000 }),
    });
    const slow = fetch(url(listener, '/anything')).catch(() => undefined);

    const startedAt = performance.now();
    await listener.close();
    running.splice(running.indexOf(listener), 1);
    await slow;

    expect(performance.now() - startedAt).toBeLessThan(5_000);
  });
});
