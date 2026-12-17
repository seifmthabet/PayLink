import { afterEach, describe, expect, it } from 'vitest';

import { paymentRequeryConfig } from './payment-requery.config.js';

const ORIGINAL = process.env.PAYMENT_REQUERY_DELAYS_SECONDS;

afterEach(() => {
  if (ORIGINAL === undefined) {
    delete process.env.PAYMENT_REQUERY_DELAYS_SECONDS;
  } else {
    process.env.PAYMENT_REQUERY_DELAYS_SECONDS = ORIGINAL;
  }
});

describe('paymentRequeryConfig', () => {
  it('defaults to the 1, 5 and 15 minute retry schedule', () => {
    delete process.env.PAYMENT_REQUERY_DELAYS_SECONDS;

    expect(paymentRequeryConfig()).toEqual({
      delaysSeconds: [60, 300, 900],
      delaysMs: [60_000, 300_000, 900_000],
    });
  });

  it('parses short second-based delays for fast tests', () => {
    process.env.PAYMENT_REQUERY_DELAYS_SECONDS = '1, 2, 3';

    expect(paymentRequeryConfig()).toEqual({
      delaysSeconds: [1, 2, 3],
      delaysMs: [1_000, 2_000, 3_000],
    });
  });

  it.each(['60,300', '60,300,900,1200', '0,300,900', '60,300,abc', '60,60,300'])(
    'rejects invalid PAYMENT_REQUERY_DELAYS_SECONDS=%s',
    (raw) => {
      process.env.PAYMENT_REQUERY_DELAYS_SECONDS = raw;

      expect(() => paymentRequeryConfig()).toThrow(
        /PAYMENT_REQUERY_DELAYS_SECONDS/,
      );
    },
  );
});
