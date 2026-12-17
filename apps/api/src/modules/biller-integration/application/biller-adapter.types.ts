import type { Money } from '@repo/shared-kernel';

/**
 * Canonical biller vocabulary (decision D2-080).
 *
 * Every adapter translates its biller's protocol into these shapes, so nothing
 * outside `biller-integration` ever sees XML, piasters, HTTP status codes or a
 * biller's own error codes.
 */

/** Same shape the catalog uses for biller codes, for example ELECTROCO. */
export const BILLER_CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,49}$/;

/**
 * Why a biller definitively said no. The payment flow maps each code to a
 * customer message (P2-24).
 *
 * BILLER_UNAVAILABLE means the request never reached the biller (connection
 * refused before sending), so nothing was paid and the hold can be released
 * safely (decision D2-069).
 */
export const REFUSAL_REASONS = [
  'INVALID_ACCOUNT',
  'AMOUNT_NOT_ACCEPTED',
  'BILL_ALREADY_PAID',
  'ACCOUNT_SUSPENDED',
  'BILLER_UNAVAILABLE',
  'REJECTED_BY_BILLER',
] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

/** What a biller's integration can and cannot do. */
export interface BillerCapabilities {
  /** The biller answers a bill inquiry in real time (NetCo does not). */
  readonly liveInquiry: boolean;
  /** The biller replies "accepted" first and confirms later (TopUpNet). */
  readonly asyncPayments: boolean;
}

/** Customer-supplied values by field name, already checked against the catalog. */
export type BillerInputs = Readonly<Record<string, string>>;

// ---- Bill inquiry ----

export interface BillInquiryRequest {
  readonly inputs: BillerInputs;
}

/**
 * - FOUND: the biller returned the bill.
 * - NOT_FOUND: the biller does not know this account.
 * - NOT_SUPPORTED: the biller has no live inquiry.
 * - UNAVAILABLE: no usable answer (timeout, refused connection, server error).
 *   Nothing is at stake, so the caller may simply retry an inquiry.
 */
export type BillInquiryResult =
  | {
      readonly status: 'FOUND';
      readonly amountDue: Money;
      readonly billRef?: string;
      readonly customerName?: string;
      /** ISO date, for example 2026-12-31. */
      readonly dueDate?: string;
    }
  | { readonly status: 'NOT_FOUND' }
  | { readonly status: 'NOT_SUPPORTED' }
  | { readonly status: 'UNAVAILABLE' };

// ---- Payment ----

export interface BillerPaymentRequest {
  /**
   * PayLink's unique payment reference. It is sent to the biller, which
   * deduplicates on it, so repeating the same request is safe (decision D2-094).
   */
  readonly reference: string;
  readonly inputs: BillerInputs;
  /** The bill amount the biller receives. PayLink's own fee is not part of it. */
  readonly amount: Money;
  /** The bill reference returned by the inquiry, when the biller issues one. */
  readonly billRef?: string;
}

/**
 * - PAID: the biller confirmed the payment.
 * - ACCEPTED_PENDING: the biller accepted it and will confirm later (async billers).
 * - REFUSED: the biller definitively said no, with a canonical reason.
 * - TIMEOUT: the outcome is UNKNOWN: no answer in time, or an ambiguous reply such
 *   as an HTTP 5xx. The money must stay held until the outcome is known.
 */
export type BillerPaymentResult =
  | { readonly status: 'PAID'; readonly billerReference: string }
  | { readonly status: 'ACCEPTED_PENDING'; readonly billerReference?: string }
  | {
      readonly status: 'REFUSED';
      readonly reasonCode: RefusalReason;
      readonly message: string;
      /**
       * The biller's validated reason code, for support and audit diagnostics.
       * Never a raw biller message or payload, and never shown to customers.
       */
      readonly billerReasonCode?: string;
    }
  | { readonly status: 'TIMEOUT' };

/**
 * A status query answers like a payment, plus NOT_FOUND when the biller has no
 * payment with that reference (decision D2-099). TIMEOUT means the status could
 * not be learned, so the payment stays as it was.
 */
export type BillerStatusResult =
  BillerPaymentResult | { readonly status: 'NOT_FOUND' };
