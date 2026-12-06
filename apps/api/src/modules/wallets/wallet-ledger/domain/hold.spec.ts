import { describe, expect, it } from 'vitest';
import { captureTransition, releaseTransition, validateCaptureAmounts } from './hold.js';

describe('wallet hold transitions and capture amounts', () => {
  it('splits the fee between platform and agent exactly', () => {
    expect(validateCaptureAmounts(
      { billAmount: '90.00', fee: '10.00', commission: '4.00' },
      '100.00',
    )).toEqual({
      billAmount: '90.00', fee: '10.00', commission: '4.00', platformFee: '6.00',
    });
  });

  it('accepts zero fee and commission', () => {
    expect(validateCaptureAmounts(
      { billAmount: '100.00', fee: '0.00', commission: '0.00' },
      '100.00',
    ).platformFee).toBe('0.00');
  });

  it('rejects a split that does not equal the hold amount', () => {
    expect(() => validateCaptureAmounts(
      { billAmount: '90.00', fee: '9.00', commission: '0.00' },
      '100.00',
    )).toThrow(expect.objectContaining({ code: 'HOLD_CAPTURE_AMOUNT_MISMATCH' }));
  });

  it('rejects commission above the fee', () => {
    expect(() => validateCaptureAmounts(
      { billAmount: '90.00', fee: '10.00', commission: '10.01' },
      '100.00',
    )).toThrow(expect.objectContaining({ code: 'HOLD_COMMISSION_EXCEEDS_FEE' }));
  });

  it('makes capture and release replays explicit and forbids reversing a final state', () => {
    expect(captureTransition('CAPTURED')).toBe('REPLAY');
    expect(releaseTransition('RELEASED')).toBe('REPLAY');
    expect(() => captureTransition('RELEASED')).toThrow(expect.objectContaining({ code: 'HOLD_ALREADY_RELEASED' }));
    expect(() => releaseTransition('CAPTURED')).toThrow(expect.objectContaining({ code: 'HOLD_ALREADY_CAPTURED' }));
  });
});
