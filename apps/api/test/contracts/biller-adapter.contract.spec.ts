import { Money } from '@repo/shared-kernel';
import {
  assertCanonicalInquiryResult,
  assertCanonicalPaymentResult,
  assertCanonicalStatusResult,
} from './biller-adapter.contract.js';

/**
 * The contract suite is only useful if it fails for a bad adapter. These tests
 * feed it deliberately wrong answers and expect it to complain.
 */
describe('contract checks reject results that break the contract', () => {
  describe('payment results', () => {
    it.each([
      ['PAID', { status: 'PAID', billerReference: 'B-1' }],
      ['ACCEPTED_PENDING without a reference', { status: 'ACCEPTED_PENDING' }],
      [
        'REFUSED',
        {
          status: 'REFUSED',
          reasonCode: 'INVALID_ACCOUNT',
          message: 'Unknown account',
        },
      ],
      ['TIMEOUT', { status: 'TIMEOUT' }],
    ])('accepts %s', (_name, result) => {
      expect(() => assertCanonicalPaymentResult(result)).not.toThrow();
    });

    it.each([
      ['a PAID result without a biller reference', { status: 'PAID' }],
      [
        'a PAID result with an empty biller reference',
        { status: 'PAID', billerReference: '' },
      ],
      [
        'a result carrying the biller raw payload',
        { status: 'PAID', billerReference: 'B-1', raw: '<xml/>' },
      ],
      [
        'a result carrying an HTTP status',
        { status: 'TIMEOUT', httpStatus: 504 },
      ],
      [
        'a REFUSED result with a biller-specific reason code',
        { status: 'REFUSED', reasonCode: 'E-4017', message: 'Refused' },
      ],
      [
        'a REFUSED result without a message',
        { status: 'REFUSED', reasonCode: 'INVALID_ACCOUNT' },
      ],
      ['a status the payment flow does not know', { status: 'COMPLETED' }],
      [
        'NOT_FOUND, which only a status query may return',
        { status: 'NOT_FOUND' },
      ],
      ['null', null],
      ['a string', 'PAID'],
    ])('rejects %s', (_name, result) => {
      expect(() => assertCanonicalPaymentResult(result)).toThrow();
    });
  });

  describe('status results', () => {
    it('accepts NOT_FOUND', () => {
      expect(() =>
        assertCanonicalStatusResult({ status: 'NOT_FOUND' }),
      ).not.toThrow();
    });

    it('rejects an unknown status', () => {
      expect(() =>
        assertCanonicalStatusResult({ status: 'PENDING' }),
      ).toThrow();
    });
  });

  describe('inquiry results', () => {
    const found = { status: 'FOUND', amountDue: new Money('350.00', 'EGP') };

    it.each([
      ['FOUND with Money', found],
      ['NOT_FOUND', { status: 'NOT_FOUND' }],
      ['NOT_SUPPORTED', { status: 'NOT_SUPPORTED' }],
      ['UNAVAILABLE', { status: 'UNAVAILABLE' }],
    ])('accepts %s', (_name, result) => {
      expect(() => assertCanonicalInquiryResult(result)).not.toThrow();
    });

    it.each([
      [
        'an amount that is a number, not Money',
        { status: 'FOUND', amountDue: 350 },
      ],
      [
        'an amount that is a string, not Money',
        { status: 'FOUND', amountDue: '350.00' },
      ],
      ['a zero amount', { status: 'FOUND', amountDue: new Money('0', 'EGP') }],
      [
        'a negative amount',
        { status: 'FOUND', amountDue: new Money('-5', 'EGP') },
      ],
      [
        'an amount in another currency',
        { status: 'FOUND', amountDue: new Money('5', 'USD') },
      ],
      ['TIMEOUT, which is a payment status', { status: 'TIMEOUT' }],
      ['extra raw fields', { ...found, raw: '<xml/>' }],
    ])('rejects %s', (_name, result) => {
      expect(() => assertCanonicalInquiryResult(result)).toThrow();
    });
  });
});
