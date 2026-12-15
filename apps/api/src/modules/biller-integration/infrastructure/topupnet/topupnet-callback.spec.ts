import { createHmac } from 'node:crypto';
import type { Clock } from '@repo/shared-kernel';

import { UnauthorizedDomainError } from '../../../../common/errors/domain.error.js';
import { DomainValidationError } from '../../../../common/errors/domain.error.js';
import {
  TopUpNetCallbackProtocol,
  toBillerCallbackEvent,
  topUpNetCallbackSchema,
  verifyTopUpNetSignature,
} from './topupnet-callback.js';

const SECRET = 'test-secret-topupnet-callback';
const fixedClock = (iso: string): Clock => ({
  now: () => new Date(iso),
});
const body = {
  event: 'topup.completed' as const,
  topup_id: 'TN-1',
  reference: 'PL-1',
  status: 'SUCCESS' as const,
  amount: '10.00',
  timestamp: '2026-12-12T10:00:00.000Z',
};
const rawBody = Buffer.from(JSON.stringify(body));
const sign = (payload: Buffer, secret = SECRET) =>
  `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`;

describe('TopUpNet callback protocol', () => {
  it('accepts a valid HMAC-SHA256 signature over the exact raw body', () => {
    expect(() =>
      verifyTopUpNetSignature(rawBody, sign(rawBody), SECRET),
    ).not.toThrow();
  });

  it.each([
    ['missing', undefined],
    ['malformed', 'sha256=invalid'],
    ['wrong prefix', `md5=${'a'.repeat(64)}`],
    ['wrong digest', `sha256=${'a'.repeat(64)}`],
  ])('rejects a %s signature', (_label, signature) => {
    expect(() =>
      verifyTopUpNetSignature(rawBody, signature, SECRET),
    ).toThrow(UnauthorizedDomainError);
  });

  it('rejects a signature made with another secret', () => {
    expect(() =>
      verifyTopUpNetSignature(rawBody, sign(rawBody, 'other-secret'), SECRET),
    ).toThrow(UnauthorizedDomainError);
  });

  it('rejects a tampered body', () => {
    const tampered = Buffer.from(JSON.stringify({ ...body, amount: '99.00' }));
    expect(() =>
      verifyTopUpNetSignature(tampered, sign(rawBody), SECRET),
    ).toThrow(UnauthorizedDomainError);
  });

  it('rejects a malformed callback body', () => {
    expect(
      topUpNetCallbackSchema.safeParse({
        ...body,
        reference: '',
        status: 'PENDING',
        amount: 'not-money',
      }).success,
    ).toBe(false);
    expect(
      topUpNetCallbackSchema.safeParse({
        event: 'topup.completed',
        topup_id: 'TN-1',
      }).success,
    ).toBe(false);

    const protocol = new TopUpNetCallbackProtocol(
      { callbackSecret: SECRET },
      fixedClock('2026-12-12T10:05:00.000Z'),
    );
    expect(() =>
      protocol.parse(rawBody, sign(rawBody), { reference: 'PL-1' }),
    ).toThrow(DomainValidationError);
  });

  it('verifies and parses a signed callback into the canonical event', () => {
    const protocol = new TopUpNetCallbackProtocol(
      { callbackSecret: SECRET },
      fixedClock('2026-12-12T10:05:00.000Z'),
    );
    expect(protocol.parse(rawBody, sign(rawBody), body)).toEqual({
      billerCode: 'TOPUPNET',
      reference: 'PL-1',
      externalReference: 'TN-1',
      status: 'COMPLETED',
      amount: '10.00',
    });
  });

  it('rejects stale or far-future callback timestamps outside the replay window', () => {
    const protocol = new TopUpNetCallbackProtocol(
      { callbackSecret: SECRET, callbackMaxAgeMs: 60_000 },
      fixedClock('2026-12-12T10:05:00.000Z'),
    );

    expect(() => protocol.parse(rawBody, sign(rawBody), body)).toThrow(
      expect.objectContaining({
        constructor: DomainValidationError,
        code: 'STALE_CALLBACK_TIMESTAMP',
      }),
    );

    const futureBody = { ...body, timestamp: '2026-12-12T10:07:00.000Z' };
    const futureRaw = Buffer.from(JSON.stringify(futureBody));
    expect(() =>
      protocol.parse(futureRaw, sign(futureRaw), futureBody),
    ).toThrow(
      expect.objectContaining({
        constructor: DomainValidationError,
        code: 'STALE_CALLBACK_TIMESTAMP',
      }),
    );
  });

  it('maps a successful TopUpNet callback to the canonical event', () => {
    expect(toBillerCallbackEvent(topUpNetCallbackSchema.parse(body))).toEqual({
      billerCode: 'TOPUPNET',
      reference: 'PL-1',
      externalReference: 'TN-1',
      status: 'COMPLETED',
      amount: '10.00',
    });
  });

  it('maps a failed callback to a canonical failure with a sanitized reason', () => {
    const failed = topUpNetCallbackSchema.parse({
      ...body,
      status: 'FAILED',
      failure_code: 'OPERATOR_REJECTED',
    });

    expect(toBillerCallbackEvent(failed)).toMatchObject({
      status: 'FAILED',
      failureCode: 'OPERATOR_REJECTED',
      failureReason: 'TopUpNet rejected the top-up',
    });

    const generic = topUpNetCallbackSchema.parse({
      ...body,
      status: 'FAILED',
      failure_code: 'UPSTREAM_TIMEOUT',
    });
    expect(toBillerCallbackEvent(generic)).toMatchObject({
      status: 'FAILED',
      failureCode: 'UPSTREAM_TIMEOUT',
      failureReason: 'TopUpNet could not complete the top-up',
    });
  });
});
