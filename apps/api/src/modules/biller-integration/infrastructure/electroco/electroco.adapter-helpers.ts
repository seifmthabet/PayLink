import type {
  BillerPaymentResult,
  RefusalReason,
} from '../../application/biller-adapter.types.js';

export const ELECTROCO_CODE = 'ELECTROCO';

const REFUSAL_REASON_BY_ERROR_CODE: ReadonlyMap<string, RefusalReason> =
  new Map([
    ['METER_NOT_FOUND', 'INVALID_ACCOUNT'],
    ['AMOUNT_MISMATCH', 'AMOUNT_NOT_ACCEPTED'],
    ['BILL_ALREADY_PAID', 'BILL_ALREADY_PAID'],
    ['AMOUNT_EXCEEDS_BILL', 'AMOUNT_NOT_ACCEPTED'],
    ['ACCOUNT_SUSPENDED', 'ACCOUNT_SUSPENDED'],
  ]);

const REFUSAL_MESSAGES: Readonly<Record<RefusalReason, string>> = {
  INVALID_ACCOUNT: 'ElectroCo does not recognise this meter number',
  AMOUNT_NOT_ACCEPTED: 'ElectroCo does not accept this amount for the bill',
  BILL_ALREADY_PAID: 'ElectroCo says this bill is already paid',
  ACCOUNT_SUSPENDED: 'ElectroCo says this account is suspended',
  BILLER_UNAVAILABLE: 'ElectroCo could not be reached',
  REJECTED_BY_BILLER: 'ElectroCo rejected the payment',
};

export function refusalReasonForErrorCode(code: string): RefusalReason {
  return REFUSAL_REASON_BY_ERROR_CODE.get(code) ?? 'REJECTED_BY_BILLER';
}

export function refused(reasonCode: RefusalReason): BillerPaymentResult {
  return {
    status: 'REFUSED',
    reasonCode,
    message: REFUSAL_MESSAGES[reasonCode],
  };
}
