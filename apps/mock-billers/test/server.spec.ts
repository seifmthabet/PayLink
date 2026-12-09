import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { BillerDefinition } from '../src/billers/biller-definition.js';
import { createBillerApp } from '../src/server.js';

/** A biller with one business route that echoes the control settings it received. */
function stubBiller(reset: () => void = () => undefined): BillerDefinition {
  return {
    code: 'STUB',
    name: 'Stub',
    defaultPort: 4999,
    portEnvVar: 'MOCK_STUB_PORT',
    register: (app) => {
      app.get('/ping', (_req, res) => {
        res.json({ pong: true, control: res.locals.control as unknown });
      });
      app.post('/echo', (req, res) => {
        res.json({ received: req.body as unknown });
      });
    },
    reset,
  };
}

describe('createBillerApp', () => {
  it('answers /health with the biller code', async () => {
    const { app } = createBillerApp(stubBiller());

    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'ok', biller: 'STUB' });
    expect(typeof response.body.uptimeSeconds).toBe('number');
  });

  it('hides the framework header', async () => {
    const { app } = createBillerApp(stubBiller());

    const response = await request(app).get('/health');

    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('serves the biller routes with normal settings by default', async () => {
    const { app } = createBillerApp(stubBiller());

    const response = await request(app).get('/ping');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      pong: true,
      control: { delayMs: 0, failWith: null, duplicateCallback: false },
    });
  });

  it('answers an unknown path with a JSON 404', async () => {
    const { app } = createBillerApp(stubBiller());

    const response = await request(app).get('/nope');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
  });

  it('answers a malformed JSON body with a JSON 400', async () => {
    const { app } = createBillerApp(stubBiller());

    const response = await request(app)
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('invalid_json');
  });

  it('answers a body above 100 kb with 413', async () => {
    const { app } = createBillerApp(stubBiller());

    const response = await request(app)
      .post('/echo')
      .send({ filler: 'x'.repeat(120_000) });

    expect(response.status).toBe(413);
    expect(response.body).toEqual({ error: 'payload_too_large' });
  });
});

describe('POST /__control', () => {
  it('shows the current settings', async () => {
    const { app } = createBillerApp(stubBiller());

    const response = await request(app).get('/__control');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      delayMs: 0,
      failWith: null,
      duplicateCallback: false,
    });
  });

  it('sets delayMs, failWith and duplicateCallback', async () => {
    const { app, control } = createBillerApp(stubBiller());

    const response = await request(app)
      .post('/__control')
      .send({ delayMs: 12_000, failWith: 'METER_NOT_FOUND', duplicateCallback: true });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      delayMs: 12_000,
      failWith: 'METER_NOT_FOUND',
      duplicateCallback: true,
    });
    expect(control.snapshot()).toEqual(response.body);
  });

  it('keeps the settings that the update does not mention', async () => {
    const { app } = createBillerApp(stubBiller());

    await request(app).post('/__control').send({ duplicateCallback: true });
    const response = await request(app).post('/__control').send({ delayMs: 5 });

    expect(response.body).toEqual({
      delayMs: 5,
      failWith: null,
      duplicateCallback: true,
    });
  });

  it('rejects invalid settings with every problem and changes nothing', async () => {
    const { app, control } = createBillerApp(stubBiller());

    const response = await request(app)
      .post('/__control')
      .send({ delayMs: -1, nope: true });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('invalid_control_settings');
    expect(response.body.details).toHaveLength(2);
    expect(control.snapshot().delayMs).toBe(0);
  });

  it('resets the settings and the biller data', async () => {
    const reset = vi.fn();
    const { app } = createBillerApp(stubBiller(reset));
    await request(app).post('/__control').send({ failWith: 'SERVER_ERROR', delayMs: 9 });

    const response = await request(app).post('/__control/reset');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      delayMs: 0,
      failWith: null,
      duplicateCallback: false,
    });
    expect(reset).toHaveBeenCalledOnce();
  });
});

describe('simulated behavior', () => {
  it('waits delayMs before answering a business request', async () => {
    const { app } = createBillerApp(stubBiller());
    await request(app).post('/__control').send({ delayMs: 80 });

    const start = performance.now();
    const response = await request(app).get('/ping');
    const elapsed = performance.now() - start;

    expect(response.status).toBe(200);
    expect(elapsed).toBeGreaterThanOrEqual(70);
  });

  it('does not delay /health or /__control', async () => {
    const { app } = createBillerApp(stubBiller());
    await request(app).post('/__control').send({ delayMs: 2_000 });

    const start = performance.now();
    await request(app).get('/health').expect(200);
    await request(app).get('/__control').expect(200);

    expect(performance.now() - start).toBeLessThan(1_000);
  });

  it('answers 500 for SERVER_ERROR', async () => {
    const { app } = createBillerApp(stubBiller());
    await request(app).post('/__control').send({ failWith: 'SERVER_ERROR' });

    const response = await request(app).get('/ping');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: 'simulated_server_error' });
  });

  it('closes the connection for DROP_CONNECTION', async () => {
    const { app } = createBillerApp(stubBiller());
    await request(app).post('/__control').send({ failWith: 'DROP_CONNECTION' });

    await expect(request(app).get('/ping')).rejects.toThrow();
  });

  it('keeps /health and /__control reachable while the biller is broken', async () => {
    const { app } = createBillerApp(stubBiller());
    await request(app).post('/__control').send({ failWith: 'DROP_CONNECTION' });

    await request(app).get('/health').expect(200);
    await request(app).get('/__control').expect(200);
  });

  it('hands any other failure code to the biller routes', async () => {
    const { app } = createBillerApp(stubBiller());
    await request(app).post('/__control').send({ failWith: 'METER_NOT_FOUND' });

    const response = await request(app).get('/ping');

    expect(response.status).toBe(200);
    expect(response.body.control.failWith).toBe('METER_NOT_FOUND');
  });

  it('returns to normal after a reset', async () => {
    const { app } = createBillerApp(stubBiller());
    await request(app).post('/__control').send({ failWith: 'SERVER_ERROR' });
    await request(app).post('/__control/reset');

    await request(app).get('/ping').expect(200);
  });

  it('keeps one control state per app', async () => {
    const electro = createBillerApp(stubBiller());
    const aqua = createBillerApp(stubBiller());
    await request(electro.app).post('/__control').send({ failWith: 'SERVER_ERROR' });

    await request(electro.app).get('/ping').expect(500);
    await request(aqua.app).get('/ping').expect(200);
  });
});
