import type {
  BillerCapabilities,
  BillerPaymentRequest,
  BillerPaymentResult,
  BillerStatusResult,
  BillInquiryRequest,
  BillInquiryResult,
} from '../biller-adapter.types.js';

/** All registered adapters, as one list (multi-provider token, decision D2-081). */
export const BILLER_ADAPTERS = Symbol('BILLER_ADAPTERS');

/** The factory other modules use to find the adapter for a biller code. */
export const BILLER_ADAPTER_FACTORY = Symbol('BILLER_ADAPTER_FACTORY');

/**
 * The contract every biller integration implements: one class per biller that
 * hides its protocol (REST, XML, async callbacks, batch files) behind three calls.
 *
 * Rules every adapter must follow. The shared contract suite in
 * `test/contracts/biller-adapter.contract.ts` checks each of them:
 *
 * 1. Never throw for something a biller can do. Refusals, "not found" and
 *    timeouts are returned as results. A thrown error means a bug in PayLink.
 * 2. Never leak the biller's own types: no raw XML or JSON, no HTTP status
 *    codes, no biller error codes. Map them to the canonical results.
 * 3. Money is exact: amounts are `Money` values in EGP, whatever unit the biller uses.
 * 4. `pay` sends `reference` to the biller, so calling it again with the same
 *    reference returns the same outcome and never pays twice.
 * 5. A read timeout, or an ambiguous reply such as HTTP 5xx, returns TIMEOUT.
 *    A connection refused before anything was sent returns REFUSED with the
 *    reason BILLER_UNAVAILABLE.
 * 6. Do not change the request object you are given.
 */
export interface BillerAdapter {
  /** The catalog biller code this adapter serves, for example ELECTROCO. */
  readonly code: string;
  readonly capabilities: BillerCapabilities;

  /** Asks the biller what the customer owes. Returns NOT_SUPPORTED without a live inquiry. */
  inquire(request: BillInquiryRequest): Promise<BillInquiryResult>;

  /** Sends the payment. See BillerPaymentResult for what each status means. */
  pay(request: BillerPaymentRequest): Promise<BillerPaymentResult>;

  /** Asks the biller what became of the payment with this reference. */
  queryStatus(reference: string): Promise<BillerStatusResult>;
}
