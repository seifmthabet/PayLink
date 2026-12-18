/**
 * Maximum lifetime of a successful inquiry quote. The inquiry itself is
 * stateless; the expiry tells clients to re-inquire before paying and keeps
 * sensitive customer input from being considered fresh indefinitely.
 */
export const BILL_INQUIRY_TTL_MS = 30_000;

export interface BillInquiryInput {
  readonly billerCode: string;
  readonly serviceCode: string;
  readonly customerInputs: Readonly<Record<string, string>>;
  /** Required for open-amount services; omitted for fixed-amount services. */
  readonly amount?: string;
}

/**
 * The only shape returned to callers. It deliberately omits biller-only data
 * such as customer name and due date, as well as the submitted customer
 * inputs.
 */
export interface BillInquiryResultView {
  readonly inquiryId: string;
  readonly billerCode: string;
  readonly serviceCode: string;
  readonly billerReference?: string;
  readonly amountMode: 'fixed' | 'open';
  readonly billAmount: string;
  readonly serviceFee: string;
  readonly totalAmount: string;
  readonly currency: string;
  readonly status: 'success';
  readonly expiresAt: string;
}
