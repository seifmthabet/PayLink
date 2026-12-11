import { describe, expect, it } from 'vitest';
import { MAX_DELAY_MS } from '../src/control/control-state.js';
import { parseControlUpdate } from '../src/control/control-update.js';

describe('parseControlUpdate', () => {
  it('accepts every setting together', () => {
    expect(
      parseControlUpdate({ delayMs: 12_000, failWith: 'E-42', duplicateCallback: true }),
    ).toEqual({
      ok: true,
      value: { delayMs: 12_000, failWith: 'E-42', duplicateCallback: true },
    });
  });

  it('accepts an empty object as "change nothing"', () => {
    expect(parseControlUpdate({})).toEqual({ ok: true, value: {} });
  });

  it('accepts null to clear a failure', () => {
    expect(parseControlUpdate({ failWith: null })).toEqual({
      ok: true,
      value: { failWith: null },
    });
  });

  it.each([null, 'text', 42, [], [{ delayMs: 1 }]])(
    'rejects a body that is not a JSON object: %j',
    (body) => {
      expect(parseControlUpdate(body)).toEqual({
        ok: false,
        errors: ['The body must be a JSON object'],
      });
    },
  );

  it.each([0, 1, MAX_DELAY_MS])('accepts delayMs %i', (delayMs) => {
    expect(parseControlUpdate({ delayMs })).toEqual({ ok: true, value: { delayMs } });
  });

  it.each([-1, MAX_DELAY_MS + 1, 1.5, '100', null, Number.NaN])(
    'rejects delayMs %j',
    (delayMs) => {
      const parsed = parseControlUpdate({ delayMs });
      expect(parsed.ok).toBe(false);
    },
  );

  it.each(['', 'has space', 'a'.repeat(65), 'semi;colon', 42, true])(
    'rejects failWith %j',
    (failWith) => {
      expect(parseControlUpdate({ failWith }).ok).toBe(false);
    },
  );

  it.each(['SERVER_ERROR', 'DROP_CONNECTION', 'METER_NOT_FOUND', 'a.b-c_9'])(
    'accepts failWith %s',
    (failWith) => {
      expect(parseControlUpdate({ failWith })).toEqual({ ok: true, value: { failWith } });
    },
  );

  it.each(['true', 1, null])('rejects duplicateCallback %j', (duplicateCallback) => {
    expect(parseControlUpdate({ duplicateCallback }).ok).toBe(false);
  });

  it('rejects a typo in a key instead of ignoring it', () => {
    expect(parseControlUpdate({ delayMS: 100 })).toEqual({
      ok: false,
      errors: ['"delayMS" is not a control setting'],
    });
  });

  it('reports every problem together', () => {
    const parsed = parseControlUpdate({
      delayMs: -5,
      failWith: '',
      duplicateCallback: 'yes',
      extra: 1,
    });

    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.errors).toHaveLength(4);
    }
  });
});
