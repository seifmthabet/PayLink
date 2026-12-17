import { Money } from '@repo/shared-kernel';
import { describe, expect, it } from 'vitest';

import { DomainValidationError } from '../../../common/errors/domain.error.js';
import {
  evaluateAccountLimit,
  evaluateSinglePaymentLimit,
  parsePositiveLimit,
} from './account-limit.js';

describe('account limit evaluation', () => {
  it('allows BASIC usage exactly at the limit', () => {
    const decision = evaluateAccountLimit({
      usedAmount: new Money('4000.00', 'EGP'),
      requestedAmount: new Money('1000.00', 'EGP'),
      maximumAmount: parsePositiveLimit('5000.00'),
    });

    expect(decision.allowed).toBe(true);
    expect(decision.usage.remainingAmount.toFixed(2)).toBe('1000.00');
  });

  it('rejects BASIC usage above the limit', () => {
    const decision = evaluateAccountLimit({
      usedAmount: new Money('4000.00', 'EGP'),
      requestedAmount: new Money('1000.01', 'EGP'),
      maximumAmount: parsePositiveLimit('5000.00'),
    });

    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe('ACCOUNT_LIMIT_EXCEEDED');
    expect(decision.usage.remainingAmount.toFixed(2)).toBe('1000.00');
  });

  it('rejects VERIFIED usage above the limit', () => {
    const decision = evaluateAccountLimit({
      usedAmount: new Money('28000.00', 'EGP'),
      requestedAmount: new Money('2001.00', 'EGP'),
      maximumAmount: parsePositiveLimit('30000.00'),
    });

    expect(decision.allowed).toBe(false);
  });

  it('reflects changed settings without code changes', () => {
    const configured = parsePositiveLimit('7500.00');
    const decision = evaluateAccountLimit({
      usedAmount: new Money('7000.00', 'EGP'),
      requestedAmount: new Money('500.00', 'EGP'),
      maximumAmount: configured,
    });

    expect(decision.allowed).toBe(true);
  });

  it.each(['0', '-1', 'not-money'])(
    'rejects invalid configured limit %s',
    (value) => {
      expect(() => parsePositiveLimit(value)).toThrow(DomainValidationError);
    },
  );

  it('rejects zero and negative requested amounts', () => {
    expect(() =>
      evaluateAccountLimit({
        usedAmount: new Money('0.00', 'EGP'),
        requestedAmount: new Money('0.00', 'EGP'),
        maximumAmount: new Money('5000.00', 'EGP'),
      }),
    ).toThrow(DomainValidationError);
  });

  it('allows single payment equal to singlePaymentLimit and rejects above it', () => {
    const allowed = evaluateSinglePaymentLimit({
      requestedAmount: new Money('5000.00', 'EGP'),
      singlePaymentLimit: parsePositiveLimit('5000.00'),
    });
    expect(allowed.allowed).toBe(true);

    const rejected = evaluateSinglePaymentLimit({
      requestedAmount: new Money('5000.01', 'EGP'),
      singlePaymentLimit: parsePositiveLimit('5000.00'),
    });
    expect(rejected.allowed).toBe(false);
    expect(rejected.reason).toBe('SINGLE_PAYMENT_LIMIT_EXCEEDED');
  });
});
