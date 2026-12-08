import { Money } from '@repo/shared-kernel';
import type {
  BillerAdapter,
  BillerCapabilities,
  BillerPaymentRequest,
  BillerPaymentResult,
  BillerStatusResult,
  BillInquiryRequest,
  BillInquiryResult,
} from '../../src/modules/biller-integration/index.js';
import type { BillerScenario } from './biller-adapter.contract.js';

export const FAKE_BILLER_CODE = 'FIFTHCO';

export interface FakeBillerOptions {
  code?: string;
  liveInquiry?: boolean;
  asyncPayments?: boolean;
}

/**
 * An in-memory biller integration for tests: a complete BillerAdapter in one
 * small class. It is the "fifth biller" of hard case 8: registering it needs
 * this one class and one line in the adapter registry, and no other module changes.
 *
 * The `scenario` property plays the role of a mock biller's control endpoint.
 * It needs no constructor arguments, so Nest can create it as a provider.
 */
export class FakeBillerAdapter implements BillerAdapter {
  readonly code: string;
  readonly capabilities: BillerCapabilities;

  /** How the pretend biller behaves right now. */
  scenario: BillerScenario = 'ACCEPT';

  private readonly accounts = new Map<string, Money>([
    ['12345678', new Money('200.00', 'EGP')],
  ]);
  private readonly payments = new Map<string, BillerPaymentResult>();

  constructor(options: FakeBillerOptions = {}) {
    this.code = options.code ?? FAKE_BILLER_CODE;
    this.capabilities = {
      liveInquiry: options.liveInquiry ?? true,
      asyncPayments: options.asyncPayments ?? false,
    };
  }

  inquire(request: BillInquiryRequest): Promise<BillInquiryResult> {
    return Promise.resolve(this.answerInquiry(request));
  }

  pay(request: BillerPaymentRequest): Promise<BillerPaymentResult> {
    return Promise.resolve(this.answerPayment(request));
  }

  queryStatus(reference: string): Promise<BillerStatusResult> {
    return Promise.resolve(this.answerStatus(reference));
  }

  private answerInquiry(request: BillInquiryRequest): BillInquiryResult {
    if (!this.capabilities.liveInquiry) {
      return { status: 'NOT_SUPPORTED' };
    }

    if (this.scenario === 'NO_ANSWER' || this.scenario === 'UNREACHABLE') {
      return { status: 'UNAVAILABLE' };
    }

    const amountDue = this.accounts.get(request.inputs.meterNumber ?? '');

    return amountDue
      ? { status: 'FOUND', amountDue, customerName: 'Test Customer' }
      : { status: 'NOT_FOUND' };
  }

  private answerPayment(request: BillerPaymentRequest): BillerPaymentResult {
    if (this.scenario === 'NO_ANSWER') {
      return { status: 'TIMEOUT' };
    }

    if (this.scenario === 'UNREACHABLE') {
      return {
        status: 'REFUSED',
        reasonCode: 'BILLER_UNAVAILABLE',
        message: 'The biller could not be reached',
      };
    }

    // The biller deduplicates on the payment reference.
    const previous = this.payments.get(request.reference);
    if (previous) {
      return previous;
    }

    const result = this.decide(request);
    this.payments.set(request.reference, result);
    return result;
  }

  private answerStatus(reference: string): BillerStatusResult {
    if (this.scenario === 'NO_ANSWER' || this.scenario === 'UNREACHABLE') {
      return { status: 'TIMEOUT' };
    }

    return this.payments.get(reference) ?? { status: 'NOT_FOUND' };
  }

  private decide(request: BillerPaymentRequest): BillerPaymentResult {
    if (this.scenario === 'REFUSE') {
      return {
        status: 'REFUSED',
        reasonCode: 'REJECTED_BY_BILLER',
        message: 'The biller rejected the payment',
      };
    }

    if (this.capabilities.asyncPayments) {
      return {
        status: 'ACCEPTED_PENDING',
        billerReference: `FAKE-${request.reference}`,
      };
    }

    const due = this.accounts.get(request.inputs.meterNumber ?? '');

    if (!due) {
      return {
        status: 'REFUSED',
        reasonCode: 'INVALID_ACCOUNT',
        message: 'The biller does not know this account',
      };
    }

    if (request.amount.isGreaterThan(due)) {
      return {
        status: 'REFUSED',
        reasonCode: 'AMOUNT_NOT_ACCEPTED',
        message: 'The amount is higher than the bill',
      };
    }

    return { status: 'PAID', billerReference: `FAKE-${request.reference}` };
  }
}
