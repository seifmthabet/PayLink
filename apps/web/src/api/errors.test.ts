import { describe, expect, it } from 'vitest'
import { en } from '../i18n/en'
import {
  AppError,
  NetworkError,
  appErrorFromResponse,
  callApiWithMeta,
  fieldErrorsMap,
  normalizeError,
  paymentFailureMessage,
  userMessage,
} from './errors'

function apiResponse(
  body: unknown,
  status: number,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  })
}

describe('api errors', () => {
  it('prefers body.requestId over header and falls back to x-request-id', async () => {
    const fromBody = await appErrorFromResponse(
      apiResponse(
        {
          code: 'INVALID_CREDENTIALS',
          message: 'Bad credentials',
          requestId: 'req-body-1',
        },
        401,
        { 'X-Request-Id': 'req-header-1' },
      ),
    )

    expect(fromBody).toBeInstanceOf(AppError)
    expect(fromBody.status).toBe(401)
    expect(fromBody.code).toBe('INVALID_CREDENTIALS')
    expect(fromBody.requestId).toBe('req-body-1')
    expect(userMessage(fromBody)).toBe(en.errors.invalidCredentials)

    const fromHeader = await appErrorFromResponse(
      apiResponse({ code: 'RESOURCE_NOT_FOUND', message: 'Missing' }, 404, {
        'X-Request-Id': 'req-header-2',
      }),
    )
    expect(fromHeader.requestId).toBe('req-header-2')
    expect(userMessage(fromHeader)).toBe(en.errors.notFound)
  })

  it('preserves details, field validation errors, and payment on AppError', async () => {
    const rejectedPayment = {
      id: '11111111-1111-4111-8111-111111111111',
      reference: 'PL-2026-00000077',
      status: 'REJECTED' as const,
      amount: '100.00',
      fee: '5.00',
      total: '105.00',
    }

    const validationError = await appErrorFromResponse(
      apiResponse(
        {
          code: 'VALIDATION_ERROR',
          message: 'Invalid input',
          details: { source: 'schema' },
          errors: [
            { field: 'meterNumber', message: 'Meter must be 6 digits.' },
          ],
          requestId: 'req-422-val',
        },
        422,
      ),
    )

    expect(validationError.details).toEqual({ source: 'schema' })
    expect(validationError.errors).toEqual([
      { field: 'meterNumber', message: 'Meter must be 6 digits.' },
    ])
    expect(fieldErrorsMap(validationError)).toEqual({
      meterNumber: 'Meter must be 6 digits.',
    })

    const paymentError = await appErrorFromResponse(
      apiResponse(
        {
          code: 'INSUFFICIENT_FUNDS',
          message: 'Not enough funds',
          payment: rejectedPayment,
          requestId: 'req-422-pay',
        },
        422,
      ),
    )

    expect(paymentError.payment).toEqual(rejectedPayment)
    expect(userMessage(paymentError)).toBe(en.errors.insufficientFunds)
  })

  it('maps 1.1.0 ErrorCode, PaymentRejectionCode, and PaymentFailureCode values', async () => {
    const conflict = await appErrorFromResponse(
      apiResponse({ code: 'IDEMPOTENCY_KEY_REUSED', message: 'Reused' }, 409),
    )
    expect(userMessage(conflict)).toBe(en.errors.idempotencyKeyReused)

    const inProgress = await appErrorFromResponse(
      apiResponse({ code: 'REQUEST_IN_PROGRESS', message: 'In flight' }, 409),
    )
    expect(userMessage(inProgress)).toBe(en.errors.requestInProgress)

    const refundDenied = await appErrorFromResponse(
      apiResponse({ code: 'REFUND_NOT_ALLOWED', message: 'Denied' }, 409),
    )
    expect(userMessage(refundDenied)).toBe(en.errors.refundNotAllowed)

    const inquiryUsed = await appErrorFromResponse(
      apiResponse({ code: 'INQUIRY_ALREADY_USED', message: 'Used' }, 422),
    )
    expect(userMessage(inquiryUsed)).toBe(en.errors.inquiryAlreadyUsed)

    expect(paymentFailureMessage('BILLER_ACCOUNT_SUSPENDED')).toBe(
      en.errors.billerAccountSuspended,
    )
    expect(paymentFailureMessage('NOT_FOUND_AT_BILLER')).toBe(
      en.errors.notFoundAtBiller,
    )
  })

  it('reads Idempotency-Replayed and requestId in callApiWithMeta', async () => {
    const result = await callApiWithMeta(async () => ({
      data: { id: 'tx-1' },
      response: apiResponse({ id: 'tx-1' }, 200, {
        'Idempotency-Replayed': 'true',
        'X-Request-Id': 'req-replay-1',
      }),
    }))

    expect(result).toEqual({
      data: { id: 'tx-1' },
      replayed: true,
      requestId: 'req-replay-1',
    })
  })

  it('falls back to the HTTP status for an unknown code', async () => {
    const error = await appErrorFromResponse(
      apiResponse({ code: 'SOMETHING_NEW', message: 'Nope' }, 500),
    )

    expect(userMessage(error)).toBe(en.errors.server)
  })

  it('treats a failed fetch as a network error, not an API error', () => {
    const error = normalizeError(new TypeError('fetch failed'))

    expect(error).toBeInstanceOf(NetworkError)
    expect(error).not.toBeInstanceOf(AppError)
    expect(userMessage(error)).toBe(en.errors.network)
  })

  it('maps an aborted request to the timeout message', () => {
    const error = normalizeError(
      new DOMException('The request timed out', 'TimeoutError'),
    )

    expect(error).toBeInstanceOf(NetworkError)
    expect(userMessage(error)).toBe(en.errors.timeout)
  })

  it('keeps generic copy for an unknown failure', () => {
    expect(userMessage(new Error('boom'))).toBe(en.errors.generic)
  })
})
