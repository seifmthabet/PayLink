import { Inject, Injectable } from '@nestjs/common';
import { Money } from '@repo/shared-kernel';
import { DomainValidationError } from '../../../../common/errors/domain.error.js';
import type {
  BillerCapabilities,
  BillerInputs,
  BillerPaymentRequest,
  BillerPaymentResult,
  BillerStatusResult,
  BillInquiryRequest,
  BillInquiryResult,
} from '../../application/biller-adapter.types.js';
import type { BillerAdapter } from '../../application/ports/biller-adapter.port.js';
import {
  NETCO_BATCH_OPTIONS,
  NETCO_BATCH_STORE,
  type NetCoBatchOptions,
  type NetCoBatchStore,
} from '../../application/netco-batch.port.js';
import { businessDateAt } from './netco-time.js';

export const NETCO_CODE = 'NETCO';

const REFUSAL_MESSAGES = {
  INVALID_ACCOUNT: 'NetCo does not recognise this account',
  AMOUNT_NOT_ACCEPTED: 'NetCo does not accept this amount',
  REJECTED_BY_BILLER: 'NetCo rejected the payment',
  BILLER_UNAVAILABLE: 'NetCo could not be reached',
} as const;

@Injectable()
export class NetCoAdapter implements BillerAdapter {
  readonly code = NETCO_CODE;
  readonly capabilities: BillerCapabilities = {
    liveInquiry: false,
    asyncPayments: true,
  };

  constructor(
    @Inject(NETCO_BATCH_STORE) private readonly store: NetCoBatchStore,
    @Inject(NETCO_BATCH_OPTIONS) private readonly options: NetCoBatchOptions,
  ) {}

  async inquire(_request: BillInquiryRequest): Promise<BillInquiryResult> {
    return { status: 'NOT_SUPPORTED' };
  }

  async pay(request: BillerPaymentRequest): Promise<BillerPaymentResult> {
    const account = requireAccount(request.inputs);
    const amount = toNetCoAmount(request.amount);

    await this.store.enqueue({
      reference: request.reference,
      account,
      amount,
      businessDate: businessDateAt(new Date(), this.options.timeZone),
    });

    const result = await this.statusFor(request.reference);
    if (result.status === 'NOT_FOUND') {
      throw new Error(
        `NetCo payment ${request.reference} was not visible after queueing`,
      );
    }
    return result;
  }

  async queryStatus(reference: string): Promise<BillerStatusResult> {
    return this.statusFor(reference);
  }

  private async statusFor(reference: string): Promise<BillerStatusResult> {
    const payment = await this.store.findPayment(reference);
    if (!payment) return { status: 'NOT_FOUND' };

    if (payment.state === 'PAID' && payment.billerReference) {
      return { status: 'PAID', billerReference: payment.billerReference };
    }
    if (payment.state === 'REFUSED') {
      return refusedForError(payment.errorCode);
    }
    if (payment.state === 'RESULT_INVALID') {
      return { status: 'TIMEOUT' };
    }

    return {
      status: 'ACCEPTED_PENDING',
      ...(payment.batchReference
        ? { billerReference: payment.batchReference }
        : {}),
    };
  }
}

function requireAccount(inputs: BillerInputs): string {
  const account = inputs.account?.trim() || inputs.accountNumber?.trim();
  if (!account) {
    throw new DomainValidationError(
      'NetCo needs an account number',
      'BILLER_INPUT_MISSING',
      { biller: NETCO_CODE, field: 'account' },
    );
  }
  return account;
}

function toNetCoAmount(amount: Money): string {
  if (amount.currency !== 'EGP') {
    throw new DomainValidationError(
      `NetCo only accepts EGP, got ${amount.currency}`,
      'BILLER_CURRENCY_NOT_SUPPORTED',
      { biller: NETCO_CODE, currency: amount.currency },
    );
  }
  const text = amount.toFixed(2);
  if (!amount.equals(new Money(text, 'EGP'))) {
    throw new DomainValidationError(
      `NetCo cannot take ${amount.amount} EGP: more than 2 decimals`,
      'BILLER_AMOUNT_PRECISION',
      { biller: NETCO_CODE, amount: amount.amount },
    );
  }
  if (amount.isZero() || amount.isNegative()) {
    throw new DomainValidationError(
      'NetCo requires a positive amount',
      'BILLER_AMOUNT_INVALID',
      { biller: NETCO_CODE, amount: amount.amount },
    );
  }
  return text;
}

function refusedForError(errorCode: string | null): BillerPaymentResult {
  const reasonCode =
    errorCode === 'ACCOUNT_NOT_FOUND'
      ? 'INVALID_ACCOUNT'
      : errorCode === 'INVALID_AMOUNT'
        ? 'AMOUNT_NOT_ACCEPTED'
        : 'REJECTED_BY_BILLER';
  return {
    status: 'REFUSED',
    reasonCode,
    message: REFUSAL_MESSAGES[reasonCode],
  };
}
