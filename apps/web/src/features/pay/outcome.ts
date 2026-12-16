import { AppError, NetworkError, knownCodeMessage } from '../../api/errors'
import type { Payment } from '../../api/types'
import { en } from '../../i18n/en'

export type PaymentOutcomeState =
  | { kind: 'completed'; payment: Payment; replayed?: boolean }
  | { kind: 'failed'; payment: Payment; replayed?: boolean }
  | { kind: 'refunded'; payment: Payment; replayed?: boolean }
  | { kind: 'unknown'; payment: Payment; replayed?: boolean }
  | { kind: 'processing'; payment: Payment; replayed?: boolean }
  | {
      kind: 'rejected'
      code?: string
      message: string
      requestId: string
      payment?: Payment
      replayed?: boolean
    }
  | { kind: 'in_progress'; message: string; requestId: string }
  | { kind: 'network'; code?: string; message: string }

const strings = en.pages.pay.outcome

export function outcomeForPayment(
  payment: Payment,
  options?: { replayed?: boolean },
): PaymentOutcomeState {
  const replayed = options?.replayed

  switch (payment.status) {
    case 'COMPLETED':
      return { kind: 'completed', payment, replayed }
    case 'FAILED':
      return { kind: 'failed', payment, replayed }
    case 'REFUNDED':
      return { kind: 'refunded', payment, replayed }
    case 'REJECTED':
      return {
        kind: 'rejected',
        message: payment.failureReason ?? strings.defaultFailure,
        requestId: '',
        payment,
        replayed,
      }
    case 'UNKNOWN':
      return { kind: 'unknown', payment, replayed }
    default:
      return { kind: 'processing', payment, replayed }
  }
}

export function outcomeForError(error: unknown): PaymentOutcomeState {
  if (error instanceof NetworkError) {
    return {
      kind: 'network',
      code: error.code,
      message:
        error.code === 'NETWORK_TIMEOUT'
          ? en.errors.paymentTimeout
          : en.errors.paymentNetwork,
    }
  }

  if (error instanceof AppError) {
    if (error.status >= 500) {
      return { kind: 'network', code: error.code, message: en.errors.paymentNetwork }
    }

    if (error.code === 'REQUEST_IN_PROGRESS') {
      return {
        kind: 'in_progress',
        message: en.errors.requestInProgress,
        requestId: error.requestId,
      }
    }

    if (error.code === 'ACCOUNT_BLOCKED') {
      return {
        kind: 'rejected',
        code: error.code,
        message: en.errors.paymentBlocked,
        requestId: error.requestId,
        payment: error.payment,
      }
    }

    const mapped = knownCodeMessage(error)
    return {
      kind: 'rejected',
      code: error.code,
      message:
        mapped && error.code !== 'VALIDATION_ERROR'
          ? mapped
          : en.errors.paymentFailed,
      requestId: error.requestId,
      payment: error.payment,
    }
  }

  return { kind: 'rejected', message: en.errors.paymentFailed, requestId: '' }
}
