import type {
  PaymentFailureCode,
  PaymentOutcome,
  PaymentOutcomeResult,
  PaymentStatus,
} from '@repo/contracts';
import type {
  PaymentTimeoutInput,
  PaymentTimeoutResult,
} from '../../payments/index.js';

export interface CreatePaymentInput {
  readonly billerCode: string;
  readonly serviceCode: string;
  readonly customerInputs: Readonly<Record<string, string>>;
  /** Required for open-amount services; omitted for fixed-amount services. */
  readonly amount?: string;
  /** Correlation only; never changes the request hash or payment intent. */
  readonly inquiryId?: string;
}

export interface CreateAgentPaymentInput extends CreatePaymentInput {
  readonly customerId: string;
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

export interface AgentPaymentCreationResult extends PaymentCreationResult {
  readonly commission: string;
}

export interface PaymentRefusalPayment {
  readonly id: string;
  readonly reference: string;
  readonly billerCode: string;
  readonly serviceCode: string;
  readonly amount: string;
  readonly fee: string;
  readonly commission?: string;
  readonly total: string;
  readonly currency: string;
  readonly status: PaymentStatus;
  readonly failureCode: PaymentFailureCode;
  readonly failureReason: string;
  readonly billerReference: string | null;
}

export interface PaymentRefusalErrorBody {
  readonly code: PaymentFailureCode;
  readonly message: string;
  readonly timestamp: string;
  readonly payment: PaymentRefusalPayment;
}

export interface PaymentCreationHttpResponse {
  readonly status: 200 | 202 | 422;
  readonly body: PaymentCreationResult | PaymentRefusalErrorBody;
}

export interface PaymentCreationOutcome extends PaymentCreationHttpResponse {
  /** True when this response replayed an earlier or in-flight request. */
  readonly replayed: boolean;
}

export interface AgentPaymentErrorBody {
  readonly code: PaymentFailureCode;
  readonly message: string;
  readonly timestamp: string;
  readonly payment: PaymentRefusalPayment & { readonly commission: string };
}

export interface AgentPaymentCreationHttpResponse {
  readonly status: 200 | 202 | 422;
  readonly body: AgentPaymentCreationResult | AgentPaymentErrorBody;
}

export interface AgentPaymentCreationOutcome
  extends AgentPaymentCreationHttpResponse {
  readonly replayed: boolean;
}

export interface PaymentOutcomeApplier {
  applyBillerOutcome(outcome: PaymentOutcome): Promise<PaymentOutcomeResult>;
  recordTimeout(input: PaymentTimeoutInput): Promise<PaymentTimeoutResult>;
}
