import { describe, expect, it } from 'vitest';
import {
  ControlState,
  DEFAULT_CONTROL_SETTINGS,
} from '../src/control/control-state.js';

describe('ControlState', () => {
  it('starts with normal behavior', () => {
    expect(new ControlState().snapshot()).toEqual({
      delayMs: 0,
      failWith: null,
      duplicateCallback: false,
    });
  });

  it('updates only the settings that are present', () => {
    const state = new ControlState();

    state.apply({ delayMs: 500 });
    state.apply({ duplicateCallback: true });

    expect(state.snapshot()).toEqual({
      delayMs: 500,
      failWith: null,
      duplicateCallback: true,
    });
  });

  it('clears a failure with null but keeps it when failWith is absent', () => {
    const state = new ControlState();

    state.apply({ failWith: 'SERVER_ERROR' });
    state.apply({ delayMs: 10 });
    expect(state.snapshot().failWith).toBe('SERVER_ERROR');

    state.apply({ failWith: null });
    expect(state.snapshot().failWith).toBeNull();
  });

  it('returns a copy, so a caller cannot change the state', () => {
    const state = new ControlState();
    const copy = state.snapshot() as { delayMs: number };

    copy.delayMs = 999;

    expect(state.snapshot().delayMs).toBe(0);
  });

  it('goes back to normal behavior on reset', () => {
    const state = new ControlState();
    state.apply({ delayMs: 1, failWith: 'X', duplicateCallback: true });

    state.reset();

    expect(state.snapshot()).toEqual(DEFAULT_CONTROL_SETTINGS);
  });

  it('keeps one state per instance', () => {
    const electro = new ControlState();
    const aqua = new ControlState();

    electro.apply({ failWith: 'SERVER_ERROR' });

    expect(aqua.snapshot().failWith).toBeNull();
  });
});
