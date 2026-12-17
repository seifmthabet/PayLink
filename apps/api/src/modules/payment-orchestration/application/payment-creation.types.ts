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

export interface PaymentCreationHttpResponse {
  readonly status: 200 | 202;
  readonly body: PaymentCreationResult;
}

export interface AgentPaymentErrorBody {
  readonly statusCode: 422;
  readonly code: string;
  readonly message: string;
  readonly timestamp: string;
  readonly path: string;
}

export interface AgentPaymentCreationHttpResponse {
  readonly status: 200 | 202 | 422;
  readonly body: AgentPaymentCreationResult | AgentPaymentErrorBody;
}

export interface PaymentOutcomeApplier {
  applyBillerOutcome(outcome: PaymentOutcome): Promise<PaymentOutcomeResult>;
  recordTimeout(input: PaymentTimeoutInput): Promise<PaymentTimeoutResult>;
}
