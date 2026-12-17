import type {
  PaymentOutcome,
  PaymentOutcomeResult,
} from '@repo/contracts';

export interface CreatePaymentInput {
  readonly billerCode: string;
  readonly serviceCode: string;
  readonly customerInputs: Readonly<Record<string, string>>;
  /** Correlation only; never changes the request hash or payment intent. */
  readonly inquiryId?: string;
}

export interface PaymentCreationResult {
  readonly id: string;
  readonly reference: string;
  readonly billerCode: string;
  readonly serviceCode: string;
  readonly amount: string;
  readonly fee: string;
  readonly total: string;
  readonly currency: string;
  readonly status: 'COMPLETED';
  readonly billerReference: string;
}

export interface PaymentOutcomeApplier {
  applyBillerOutcome(outcome: PaymentOutcome): Promise<PaymentOutcomeResult>;
}
