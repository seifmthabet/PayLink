import { AppError, NetworkError, knownCodeMessage } from '../../api/errors'
import type { Payment } from '../../api/types'
import { en } from '../../i18n/en'

export type PaymentOutcomeState =
  | { kind: 'completed'; payment: Payment }
  | { kind: 'failed'; payment: Payment }
  | { kind: 'refunded'; payment: Payment }
  | { kind: 'unknown'; payment: Payment }
  | { kind: 'processing'; payment: Payment }
  | { kind: 'rejected'; message: string; requestId: string }
  | { kind: 'network'; message: string }

const strings = en.pages.pay.outcome

export function outcomeForPayment(payment: Payment): PaymentOutcomeState {
  switch (payment.status) {
    case 'COMPLETED':
      return { kind: 'completed', payment }
    case 'FAILED':
      return { kind: 'failed', payment }
    case 'REFUNDED':
      return { kind: 'refunded', payment }
    case 'REJECTED':
      return {
        kind: 'rejected',
        message: payment.failureReason ?? strings.defaultFailure,
        requestId: '',
      }
    case 'UNKNOWN':
      return { kind: 'unknown', payment }
    default:
      return { kind: 'processing', payment }
  }
}

export function outcomeForError(error: unknown): PaymentOutcomeState {
  if (error instanceof NetworkError) {
    return { kind: 'network', message: en.errors.paymentNetwork }
  }

  if (error instanceof AppError) {
    if (error.status >= 500) {
      return { kind: 'network', message: en.errors.paymentNetwork }
    }

    if (error.code === 'ACCOUNT_BLOCKED') {
      return {
        kind: 'rejected',
        message: en.errors.paymentBlocked,
        requestId: error.requestId,
      }
    }

    const mapped = knownCodeMessage(error)
    return {
      kind: 'rejected',
      message:
        mapped && error.code !== 'VALIDATION_ERROR'
          ? mapped
          : en.errors.paymentFailed,
      requestId: error.requestId,
    }
  }

  return { kind: 'rejected', message: en.errors.paymentFailed, requestId: '' }
}
