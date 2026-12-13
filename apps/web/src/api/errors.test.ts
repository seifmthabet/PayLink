import { describe, expect, it } from 'vitest'
import { en } from '../i18n/en'
import {
  AppError,
  NetworkError,
  appErrorFromResponse,
  normalizeError,
  userMessage,
} from './errors'

function apiResponse(
  body: unknown,
  status: number,
  requestId = 'req-test-1',
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'X-Request-Id': requestId,
    },
  })
}

describe('api errors', () => {
  it('maps an API body to AppError with status, code and request id', async () => {
    const error = await appErrorFromResponse(
      apiResponse(
        { code: 'INVALID_CREDENTIALS', message: 'Bad credentials' },
        401,
        'req-401',
      ),
    )

    expect(error).toBeInstanceOf(AppError)
    expect(error.status).toBe(401)
    expect(error.code).toBe('INVALID_CREDENTIALS')
    expect(error.requestId).toBe('req-401')
    expect(userMessage(error)).toBe(en.errors.invalidCredentials)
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
