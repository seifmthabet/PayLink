import { Money } from '@repo/shared-kernel';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BILLER_CODE_PATTERN,
  REFUSAL_REASONS,
  type BillerAdapter,
  type BillerPaymentRequest,
  type BillerPaymentResult,
  type BillerStatusResult,
  type BillInquiryResult,
} from '../../src/modules/biller-integration/index.js';

/**
 * Shared contract tests for every BillerAdapter (P2-29, decision D2-102).
 *
 * Each adapter's own spec calls `describeBillerAdapterContract` once, with a
 * way to build the adapter wired to a test biller: a mock biller server, or an
 * in-memory fake. The same checks then run against every biller, so a new
 * integration cannot quietly break a rule the payment flow relies on.
 *
 *   describeBillerAdapterContract('ElectroCo v1', async () => ({ ... }));
 */

/**
 * How the test biller should behave for the next requests.
 * - ACCEPT: the biller works normally (this is the starting state).
 * - REFUSE: the biller refuses every payment it receives.
 * - NO_ANSWER: the biller does not answer within the adapter's timeout. Build
 *   the adapter with a short timeout so the test stays fast.
 * - UNREACHABLE: the connection is refused before anything is sent.
 */
export type BillerScenario = 'ACCEPT' | 'REFUSE' | 'NO_ANSWER' | 'UNREACHABLE';

export interface BillerContractSubject {
  /** A fresh adapter wired to its test biller. */
  readonly adapter: BillerAdapter;
  /** Inputs for an account the biller knows, for example { meterNumber: '12345678' }. */
  readonly knownAccountInputs: Readonly<Record<string, string>>;
  /** Inputs for an account the biller does not know. */
  readonly unknownAccountInputs: Readonly<Record<string, string>>;
  /** An amount the biller accepts for the known account, in EGP. */
  readonly acceptedAmount: Money;
  /** Puts the test biller into a scenario. Runs before each scenario-specific check. */
  arrange(scenario: BillerScenario): Promise<void> | void;
  /** Stops servers or clears state. Runs after each test. */
  dispose?(): Promise<void> | void;
}

// ---- Checks on canonical shapes (exported so they can be tested themselves) ----

const ALLOWED_KEYS: Record<string, readonly string[]> = {
  PAID: ['status', 'billerReference'],
  ACCEPTED_PENDING: ['status', 'billerReference'],
  REFUSED: ['status', 'reasonCode', 'message'],
  TIMEOUT: ['status'],
  NOT_FOUND: ['status'],
  NOT_SUPPORTED: ['status'],
  UNAVAILABLE: ['status'],
  FOUND: ['status', 'amountDue', 'billRef', 'customerName', 'dueDate'],
};

const PAYMENT_STATUSES = ['PAID', 'ACCEPTED_PENDING', 'REFUSED', 'TIMEOUT'];
const STATUS_STATUSES = [...PAYMENT_STATUSES, 'NOT_FOUND'];
const INQUIRY_STATUSES = ['FOUND', 'NOT_FOUND', 'NOT_SUPPORTED', 'UNAVAILABLE'];

function assertShape(
  result: unknown,
  allowedStatuses: readonly string[],
): void {
  expect(result, 'a result must be an object').toBeTypeOf('object');
  expect(result, 'a result must not be null').not.toBeNull();

  const record = result as Record<string, unknown>;
  const status = record.status;

  expect(
    allowedStatuses,
    `status "${String(status)}" is not one of the allowed statuses`,
  ).toContain(status);

  // The biller's raw payload, codes or headers must never leak into a result.
  const allowed = ALLOWED_KEYS[status as string] ?? [];
  const leaked = Object.keys(record).filter((key) => !allowed.includes(key));
  expect(leaked, `${String(status)} result has unexpected fields`).toEqual([]);
}

function assertNonEmptyString(value: unknown, what: string): void {
  expect(
    typeof value === 'string' && value.length > 0,
    `${what} is required`,
  ).toBe(true);
}

/** Throws unless `result` is a valid answer from `pay`. */
export function assertCanonicalPaymentResult(
  result: unknown,
): asserts result is BillerPaymentResult {
  assertShape(result, PAYMENT_STATUSES);
  assertStatusDetails(result as BillerStatusResult);
}

/** Throws unless `result` is a valid answer from `queryStatus`. */
export function assertCanonicalStatusResult(
  result: unknown,
): asserts result is BillerStatusResult {
  assertShape(result, STATUS_STATUSES);
  assertStatusDetails(result as BillerStatusResult);
}

function assertStatusDetails(result: BillerStatusResult): void {
  if (result.status === 'PAID') {
    assertNonEmptyString(
      result.billerReference,
      'a PAID result needs billerReference',
    );
  }

  if (
    result.status === 'ACCEPTED_PENDING' &&
    result.billerReference !== undefined
  ) {
    assertNonEmptyString(result.billerReference, 'billerReference');
  }

  if (result.status === 'REFUSED') {
    expect(
      REFUSAL_REASONS,
      `reasonCode "${String(result.reasonCode)}" is not a canonical reason`,
    ).toContain(result.reasonCode);
    assertNonEmptyString(result.message, 'a REFUSED result needs a message');
  }
}

/** Throws unless `result` is a valid answer from `inquire`. */
export function assertCanonicalInquiryResult(
  result: unknown,
): asserts result is BillInquiryResult {
  assertShape(result, INQUIRY_STATUSES);

  const inquiry = result as BillInquiryResult;
  if (inquiry.status === 'FOUND') {
    expect(inquiry.amountDue, 'amountDue must be a Money value').toBeInstanceOf(
      Money,
    );
    expect(inquiry.amountDue.currency).toBe('EGP');
    expect(
      inquiry.amountDue.isZero() || inquiry.amountDue.isNegative(),
      'amountDue must be above zero',
    ).toBe(false);
  }
}

// ---- The suite ----

export function describeBillerAdapterContract(
  name: string,
  createSubject: () => BillerContractSubject | Promise<BillerContractSubject>,
): void {
  describe(`BillerAdapter contract: ${name}`, () => {
    let subject: BillerContractSubject;
    let counter = 0;

    beforeEach(async () => {
      subject = await createSubject();
    });

    afterEach(async () => {
      await subject.dispose?.();
    });

    const paymentRequest = (
      overrides: Partial<BillerPaymentRequest> = {},
    ): BillerPaymentRequest => {
      counter += 1;
      return {
        reference: `PL-CONTRACT-${counter}`,
        inputs: { ...subject.knownAccountInputs },
        amount: subject.acceptedAmount,
        ...overrides,
      };
    };

    const isAsync = () => subject.adapter.capabilities.asyncPayments;
    const hasLiveInquiry = () => subject.adapter.capabilities.liveInquiry;

    describe('identity', () => {
      it('declares an upper-case biller code the catalog can use', () => {
        expect(subject.adapter.code).toMatch(BILLER_CODE_PATTERN);
      });

      it('declares its capabilities', () => {
        const { liveInquiry, asyncPayments } = subject.adapter.capabilities;

        expect(typeof liveInquiry).toBe('boolean');
        expect(typeof asyncPayments).toBe('boolean');
      });
    });

    describe('inquire', () => {
      it('returns the bill for a known account', async ({ skip }) => {
        if (!hasLiveInquiry()) skip();

        const result = await subject.adapter.inquire({
          inputs: subject.knownAccountInputs,
        });

        assertCanonicalInquiryResult(result);
        expect(result.status).toBe('FOUND');
      });

      it('answers NOT_FOUND for an unknown account', async ({ skip }) => {
        if (!hasLiveInquiry()) skip();

        const result = await subject.adapter.inquire({
          inputs: subject.unknownAccountInputs,
        });

        assertCanonicalInquiryResult(result);
        expect(result).toEqual({ status: 'NOT_FOUND' });
      });

      it('answers UNAVAILABLE instead of throwing when the biller does not answer', async ({
        skip,
      }) => {
        if (!hasLiveInquiry()) skip();
        await subject.arrange('NO_ANSWER');

        const result = await subject.adapter.inquire({
          inputs: subject.knownAccountInputs,
        });

        assertCanonicalInquiryResult(result);
        expect(result).toEqual({ status: 'UNAVAILABLE' });
      });

      it('answers UNAVAILABLE instead of throwing when the biller is unreachable', async ({
        skip,
      }) => {
        if (!hasLiveInquiry()) skip();
        await subject.arrange('UNREACHABLE');

        const result = await subject.adapter.inquire({
          inputs: subject.knownAccountInputs,
        });

        assertCanonicalInquiryResult(result);
        expect(result).toEqual({ status: 'UNAVAILABLE' });
      });

      it('answers NOT_SUPPORTED when the biller has no live inquiry', async ({
        skip,
      }) => {
        if (hasLiveInquiry()) skip();

        const result = await subject.adapter.inquire({
          inputs: subject.knownAccountInputs,
        });

        assertCanonicalInquiryResult(result);
        expect(result).toEqual({ status: 'NOT_SUPPORTED' });
      });
    });

    describe('pay', () => {
      it('accepts a valid payment: PAID, or ACCEPTED_PENDING for an async biller', async () => {
        const result = await subject.adapter.pay(paymentRequest());

        assertCanonicalPaymentResult(result);
        expect(result.status).toBe(isAsync() ? 'ACCEPTED_PENDING' : 'PAID');
      });

      it('answers REFUSED with a canonical reason and a message when the biller refuses', async () => {
        await subject.arrange('REFUSE');

        const result = await subject.adapter.pay(paymentRequest());

        assertCanonicalPaymentResult(result);
        expect(result.status).toBe('REFUSED');
      });

      it('refuses a payment for an unknown account with INVALID_ACCOUNT', async ({
        skip,
      }) => {
        // An async biller may accept first and fail later, so only synchronous
        // billers can answer this immediately.
        if (isAsync()) skip();

        const result = await subject.adapter.pay(
          paymentRequest({ inputs: { ...subject.unknownAccountInputs } }),
        );

        assertCanonicalPaymentResult(result);
        expect(result).toMatchObject({
          status: 'REFUSED',
          reasonCode: 'INVALID_ACCOUNT',
        });
      });

      it('returns TIMEOUT instead of throwing when the biller does not answer in time', async () => {
        await subject.arrange('NO_ANSWER');

        const result = await subject.adapter.pay(paymentRequest());

        assertCanonicalPaymentResult(result);
        expect(result).toEqual({ status: 'TIMEOUT' });
      });

      it('returns REFUSED with BILLER_UNAVAILABLE when the connection is refused before sending', async () => {
        await subject.arrange('UNREACHABLE');

        const result = await subject.adapter.pay(paymentRequest());

        assertCanonicalPaymentResult(result);
        expect(result).toMatchObject({
          status: 'REFUSED',
          reasonCode: 'BILLER_UNAVAILABLE',
        });
      });

      it('is safe to repeat: the same reference gives the same outcome', async () => {
        const request = paymentRequest();

        const first = await subject.adapter.pay(request);
        const second = await subject.adapter.pay(request);

        assertCanonicalPaymentResult(first);
        assertCanonicalPaymentResult(second);
        expect(second).toEqual(first);
      });

      it('does not modify the request it is given', async () => {
        const request = paymentRequest();
        const before = JSON.stringify(request);

        await subject.adapter.pay(request);

        expect(JSON.stringify(request)).toBe(before);
      });
    });

    describe('queryStatus', () => {
      it('reports a payment that went through', async () => {
        const request = paymentRequest();
        const paid = await subject.adapter.pay(request);
        assertCanonicalPaymentResult(paid);

        const status = await subject.adapter.queryStatus(request.reference);

        assertCanonicalStatusResult(status);
        if (isAsync()) {
          expect(['ACCEPTED_PENDING', 'PAID']).toContain(status.status);
        } else {
          expect(status).toEqual(paid);
        }
      });

      it('reports a payment the biller refused', async () => {
        await subject.arrange('REFUSE');
        const request = paymentRequest();
        await subject.adapter.pay(request);
        await subject.arrange('ACCEPT');

        const status = await subject.adapter.queryStatus(request.reference);

        assertCanonicalStatusResult(status);
        expect(status.status).toBe('REFUSED');
      });

      it('answers NOT_FOUND for a reference the biller never received', async () => {
        const status = await subject.adapter.queryStatus('PL-NEVER-SENT');

        assertCanonicalStatusResult(status);
        expect(status).toEqual({ status: 'NOT_FOUND' });
      });

      it('answers TIMEOUT instead of throwing when the biller does not answer', async () => {
        await subject.arrange('NO_ANSWER');

        const status = await subject.adapter.queryStatus('PL-ANY-REFERENCE');

        assertCanonicalStatusResult(status);
        expect(status).toEqual({ status: 'TIMEOUT' });
      });

      it('answers TIMEOUT instead of throwing when the biller is unreachable', async () => {
        await subject.arrange('UNREACHABLE');

        const status = await subject.adapter.queryStatus('PL-ANY-REFERENCE');

        assertCanonicalStatusResult(status);
        expect(status).toEqual({ status: 'TIMEOUT' });
      });
    });
  });
}
