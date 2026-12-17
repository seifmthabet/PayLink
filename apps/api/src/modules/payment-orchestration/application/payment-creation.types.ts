import type {
  PaymentOutcome,
  PaymentOutcomeResult,
} from '@repo/contracts';
import type {
  PaymentTimeoutInput,
  PaymentTimeoutResult,
} from '../../payments/index.js';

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
  readonly status: 'COMPLETED' | 'UNKNOWN';
  readonly billerReference: string | null;
}

export interface PaymentCreationHttpResponse {
  readonly status: 200 | 202;
  readonly body: PaymentCreationResult;
}

export interface PaymentOutcomeApplier {
  applyBillerOutcome(outcome: PaymentOutcome): Promise<PaymentOutcomeResult>;
  recordTimeout(input: PaymentTimeoutInput): Promise<PaymentTimeoutResult>;
}
