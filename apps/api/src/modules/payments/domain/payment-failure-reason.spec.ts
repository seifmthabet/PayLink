import { describe, expect, it } from 'vitest';

import {
  failureDetailsForCode,
  mapRefusalToFailure,
  normalizeFailureDetails,
} from './payment-failure-reason.js';

describe('payment failure reason mapping', () => {
  it.each([
    [
      'INVALID_ACCOUNT',
      'BILLER_ACCOUNT_NOT_FOUND',
      'The biller could not find that customer account.',
    ],
    [
      'AMOUNT_NOT_ACCEPTED',
      'BILLER_AMOUNT_REJECTED',
      'The biller rejected the submitted amount.',
    ],
    [
      'ACCOUNT_SUSPENDED',
      'BILLER_ACCOUNT_SUSPENDED',
      'That account is suspended at the biller.',
    ],
    [
      'BILL_ALREADY_PAID',
      'BILLER_REFUSED',
      'The biller refused this payment.',
    ],
    [
      'BILLER_UNAVAILABLE',
      'BILLER_REFUSED',
      'The biller refused this payment.',
    ],
    [
      'REJECTED_BY_BILLER',
      'BILLER_REFUSED',
      'The biller refused this payment.',
    ],
  ] as const)('maps %s to %s with a safe customer message', (reason, code, message) => {
    expect(mapRefusalToFailure(reason)).toEqual({
      failureCode: code,
      customerMessage: message,
    });
  });

  it('falls back safely for unknown or missing biller reasons', () => {
    for (const value of [undefined, null, '', 'AQ-999', 'Some raw biller XML']) {
      expect(mapRefusalToFailure(value)).toEqual({
        failureCode: 'BILLER_REFUSED',
        customerMessage: 'The biller refused this payment.',
      });
    }
  });

  it('maps every OpenAPI failure code to its fixed customer message', () => {
    expect(failureDetailsForCode('BILLER_REFUSED')).toEqual({
      failureCode: 'BILLER_REFUSED',
      customerMessage: 'The biller refused this payment.',
    });
    expect(failureDetailsForCode('BILLER_ACCOUNT_NOT_FOUND')).toEqual({
      failureCode: 'BILLER_ACCOUNT_NOT_FOUND',
      customerMessage: 'The biller could not find that customer account.',
    });
    expect(failureDetailsForCode('BILLER_AMOUNT_REJECTED')).toEqual({
      failureCode: 'BILLER_AMOUNT_REJECTED',
      customerMessage: 'The biller rejected the submitted amount.',
    });
    expect(failureDetailsForCode('BILLER_ACCOUNT_SUSPENDED')).toEqual({
      failureCode: 'BILLER_ACCOUNT_SUSPENDED',
      customerMessage: 'That account is suspended at the biller.',
    });
    expect(failureDetailsForCode('NOT_FOUND_AT_BILLER')).toEqual({
      failureCode: 'NOT_FOUND_AT_BILLER',
      customerMessage: 'No matching record was found at the biller.',
    });
  });

  it('normalizes a canonical reason or failure code and never returns raw text', () => {
    expect(normalizeFailureDetails('INVALID_ACCOUNT')).toEqual({
      failureCode: 'BILLER_ACCOUNT_NOT_FOUND',
      customerMessage: 'The biller could not find that customer account.',
    });
    expect(normalizeFailureDetails('BILLER_ACCOUNT_SUSPENDED')).toEqual({
      failureCode: 'BILLER_ACCOUNT_SUSPENDED',
      customerMessage: 'That account is suspended at the biller.',
    });
    expect(normalizeFailureDetails('OPERATOR_REJECTED')).toEqual({
      failureCode: 'BILLER_REFUSED',
      customerMessage: 'The biller refused this payment.',
    });
  });
});
