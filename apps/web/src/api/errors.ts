import { en } from '../i18n/en'

export interface AppErrorInit {
  status: number
  code: string
  message: string
  requestId: string
  details?: unknown
  cause?: unknown
}

export class AppError extends Error {
  readonly status: number
  readonly code: string
  readonly requestId: string
  readonly details?: unknown

  constructor(init: AppErrorInit) {
    super(init.message, { cause: init.cause })
    this.name = 'AppError'
    this.status = init.status
    this.code = init.code
    this.requestId = init.requestId
    this.details = init.details
  }
}

export type NetworkErrorCode = 'NETWORK_ERROR' | 'NETWORK_TIMEOUT'

export class NetworkError extends Error {
  readonly code: NetworkErrorCode
  readonly requestId = ''

  constructor(
    message: string,
    code: NetworkErrorCode = 'NETWORK_ERROR',
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'NetworkError'
    this.code = code
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function readBody(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await response.clone().json()
    return isRecord(value) ? value : null
  } catch {
    return null
  }
}

function fallbackCode(status: number): string {
  if (status === 400) return 'BAD_REQUEST'
  if (status === 401) return 'UNAUTHORIZED'
  if (status === 403) return 'FORBIDDEN'
  if (status === 404) return 'NOT_FOUND'
  if (status === 409) return 'CONFLICT'
  if (status === 422) return 'VALIDATION_ERROR'
  if (status === 429) return 'RATE_LIMITED'
  if (status >= 500) return 'SERVER_ERROR'
  return 'REQUEST_FAILED'
}

export function requestIdFrom(response: Response): string {
  return response.headers.get('x-request-id') ?? ''
}

export async function appErrorFromResponse(
  response: Response,
  errorBody?: unknown,
): Promise<AppError> {
  const body = isRecord(errorBody) ? errorBody : await readBody(response)
  const code =
    typeof body?.code === 'string' ? body.code : fallbackCode(response.status)
  const message =
    typeof body?.message === 'string' ? body.message : en.errors.generic

  return new AppError({
    status: response.status,
    code,
    message,
    requestId: requestIdFrom(response),
    details: body?.details,
  })
}

function errorName(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('name' in error)) {
    return null
  }
  const name = (error as { name?: unknown }).name
  return typeof name === 'string' ? name : null
}

export function normalizeError(error: unknown): AppError | NetworkError {
  if (error instanceof AppError || error instanceof NetworkError) {
    return error
  }

  const name = errorName(error)
  if (name === 'AbortError' || name === 'TimeoutError') {
    return new NetworkError(en.errors.timeout, 'NETWORK_TIMEOUT', {
      cause: error,
    })
  }

  return new NetworkError(en.errors.network, 'NETWORK_ERROR', { cause: error })
}

type MessageKey = keyof typeof en.errors

const messagesByCode: Record<string, MessageKey> = {
  INVALID_CREDENTIALS: 'invalidCredentials',
  ACCOUNT_BLOCKED: 'accountBlocked',
  ACCOUNT_IDENTIFIER_TAKEN: 'identifierTaken',
  ACCOUNT_PHONE_TAKEN: 'phoneTaken',
  ACCOUNT_EMAIL_TAKEN: 'emailTaken',
  VALIDATION_ERROR: 'validation',
  UNAUTHORIZED: 'unauthorized',
  FORBIDDEN: 'forbidden',
  NOT_FOUND: 'notFound',
  RESOURCE_NOT_FOUND: 'notFound',
  CONFLICT: 'conflict',
  RATE_LIMITED: 'rateLimited',
  SERVER_ERROR: 'server',
  TOPUP_PROVIDER_NOT_CONFIGURED: 'topUpProvider',
  TOPUP_AGENT_REQUIRED: 'topUpAgentOnly',
  TOPUP_CUSTOMER_REQUIRED: 'topUpCustomerRequired',
  WALLET_NOT_FOUND: 'topUpWalletNotFound',
  TOPUP_IDEMPOTENCY_KEY_REUSED: 'topUpKeyReused',
  DAILY_LIMIT: 'dailyLimit',
  SINGLE_PAYMENT_LIMIT: 'paymentLimit',
  PAYMENT_LIMIT_EXCEEDED: 'paymentLimit',
  AMOUNT_LIMIT_EXCEEDED: 'paymentLimit',
  TOO_MANY_PAYMENTS: 'tooManyPayments',
  TOO_MANY_REQUESTS: 'rateLimited',
  INSUFFICIENT_FUNDS: 'insufficientFunds',
  PAYMENT_REJECTED: 'paymentRejected',
  INQUIRY_EXPIRED: 'inquiryExpired',
  BILLER_UNAVAILABLE: 'billerUnavailable',
}

function messageForStatus(status: number): string {
  if (status === 401) return en.errors.unauthorized
  if (status === 403) return en.errors.forbidden
  if (status === 404) return en.errors.notFound
  if (status === 409) return en.errors.conflict
  if (status === 422) return en.errors.validation
  if (status === 429) return en.errors.rateLimited
  if (status >= 500) return en.errors.server
  return en.errors.generic
}

/** Friendly copy for a known API code, then HTTP status, then a generic fallback. */
export function userMessage(error: unknown): string {
  if (error instanceof NetworkError) {
    return error.code === 'NETWORK_TIMEOUT'
      ? en.errors.timeout
      : en.errors.network
  }

  if (error instanceof AppError) {
    const key = messagesByCode[error.code]
    if (key) return en.errors[key]
    return messageForStatus(error.status)
  }

  return en.errors.generic
}

/**
 * Copy for a code we explicitly know, or null so a feature can supply its own
 * domain fallback (for example a refused payment instead of "check fields").
 */
export function knownCodeMessage(error: unknown): string | null {
  if (error instanceof AppError) {
    const key = messagesByCode[error.code]
    if (key) return en.errors[key]
  }
  return null
}

export interface ApiResult<T> {
  data?: T
  error?: unknown
  response: Response
}

/**
 * Turns an openapi-fetch result into data or a typed error. Every feature API
 * call goes through here so components only ever see AppError or NetworkError.
 */
export async function callApi<T>(
  run: () => Promise<ApiResult<T>>,
): Promise<T> {
  try {
    const result = await run()

    if (result.response.ok && result.error === undefined) {
      if (result.data === undefined) {
        throw new AppError({
          status: result.response.status,
          code: 'EMPTY_RESPONSE',
          message: en.errors.generic,
          requestId: requestIdFrom(result.response),
        })
      }
      return result.data
    }

    throw await appErrorFromResponse(result.response, result.error)
  } catch (error) {
    throw normalizeError(error)
  }
}
