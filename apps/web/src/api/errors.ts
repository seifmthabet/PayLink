import { en } from '../i18n/en'
import type { Payment, PaymentFailureCode } from './types'

export interface FieldError {
  field: string
  message: string
}

export interface AppErrorInit {
  status: number
  code: string
  message: string
  requestId: string
  details?: unknown
  errors?: readonly FieldError[]
  payment?: Payment
  timestamp?: string
  cause?: unknown
}

export class AppError extends Error {
  readonly status: number
  readonly code: string
  readonly requestId: string
  readonly details?: unknown
  readonly errors: readonly FieldError[]
  readonly payment?: Payment
  readonly timestamp?: string

  constructor(init: AppErrorInit) {
    super(init.message, { cause: init.cause })
    this.name = 'AppError'
    this.status = init.status
    this.code = init.code
    this.requestId = init.requestId
    this.details = init.details
    this.errors = init.errors ?? []
    this.payment = init.payment
    this.timestamp = init.timestamp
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

async function readBody(
  response: Response,
): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await response.clone().json()
    return isRecord(value) ? value : null
  } catch {
    return null
  }
}

function parseFieldErrors(raw: unknown): FieldError[] {
  if (!Array.isArray(raw)) {
    return []
  }

  const parsed: FieldError[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const field = typeof item.field === 'string' ? item.field.trim() : ''
    const message = typeof item.message === 'string' ? item.message.trim() : ''
    if (field && message) {
      parsed.push({ field, message })
    }
  }
  return parsed
}

function fallbackCode(status: number): string {
  if (status === 400 || status === 422) return 'VALIDATION_ERROR'
  if (status === 401) return 'UNAUTHORIZED'
  if (status === 403) return 'FORBIDDEN'
  if (status === 404) return 'RESOURCE_NOT_FOUND'
  if (status === 409) return 'CONFLICT'
  if (status >= 500) return 'INTERNAL_ERROR'
  return 'INTERNAL_ERROR'
}

export function requestIdFrom(
  response: Response,
  body?: Record<string, unknown> | null,
): string {
  if (
    body &&
    typeof body.requestId === 'string' &&
    body.requestId.trim() !== ''
  ) {
    return body.requestId.trim()
  }
  return response.headers.get('x-request-id') ?? ''
}

export function isIdempotencyReplayed(response: Response): boolean {
  return response.headers.get('idempotency-replayed')?.toLowerCase() === 'true'
}

export async function appErrorFromResponse(
  response: Response,
  errorBody?: unknown,
): Promise<AppError> {
  const body = isRecord(errorBody) ? errorBody : await readBody(response)
  const code =
    typeof body?.code === 'string' && body.code.trim() !== ''
      ? body.code
      : fallbackCode(response.status)
  const message =
    typeof body?.message === 'string' && body.message.trim() !== ''
      ? body.message
      : en.errors.generic
  const errors = parseFieldErrors(body?.errors)
  const payment = isRecord(body?.payment)
    ? (body.payment as Payment)
    : undefined
  const timestamp =
    typeof body?.timestamp === 'string' ? body.timestamp : undefined

  return new AppError({
    status: response.status,
    code,
    message,
    requestId: requestIdFrom(response, body),
    details: body?.details,
    errors,
    payment,
    timestamp,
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
  // OpenAPI 1.1.0 ErrorCode
  VALIDATION_ERROR: 'validation',
  UNAUTHORIZED: 'unauthorized',
  INVALID_CREDENTIALS: 'invalidCredentials',
  FORBIDDEN: 'forbidden',
  RESOURCE_NOT_FOUND: 'notFound',
  CONFLICT: 'conflict',
  IDEMPOTENCY_KEY_REUSED: 'idempotencyKeyReused',
  REQUEST_IN_PROGRESS: 'requestInProgress',
  IDENTIFIER_TAKEN: 'identifierTaken',
  REFUND_NOT_ALLOWED: 'refundNotAllowed',
  BILLER_UNAVAILABLE: 'billerUnavailable',
  INTERNAL_ERROR: 'server',

  // OpenAPI 1.1.0 PaymentRejectionCode
  INSUFFICIENT_FUNDS: 'insufficientFunds',
  DAILY_LIMIT: 'dailyLimit',
  AMOUNT_LIMIT: 'amountLimit',
  ACCOUNT_BLOCKED: 'accountBlocked',
  VELOCITY: 'velocity',
  INQUIRY_EXPIRED: 'inquiryExpired',
  INQUIRY_NOT_FOUND: 'inquiryNotFound',
  INQUIRY_ALREADY_USED: 'inquiryAlreadyUsed',
  BILLER_DISABLED: 'billerDisabled',
  SERVICE_DISABLED: 'serviceDisabled',

  // OpenAPI 1.1.0 PaymentFailureCode
  BILLER_REFUSED: 'billerRefused',
  BILLER_ACCOUNT_NOT_FOUND: 'billerAccountNotFound',
  BILLER_AMOUNT_REJECTED: 'billerAmountRejected',
  BILLER_ACCOUNT_SUSPENDED: 'billerAccountSuspended',
  NOT_FOUND_AT_BILLER: 'notFoundAtBiller',

  // Legacy/internal aliases tolerated until API endpoints align
  NOT_FOUND: 'notFound',
  SERVER_ERROR: 'server',
  RATE_LIMITED: 'rateLimited',
  TOO_MANY_REQUESTS: 'rateLimited',
  ACCOUNT_IDENTIFIER_TAKEN: 'identifierTaken',
  ACCOUNT_PHONE_TAKEN: 'phoneTaken',
  ACCOUNT_EMAIL_TAKEN: 'emailTaken',
  TOPUP_PROVIDER_NOT_CONFIGURED: 'topUpProvider',
  TOPUP_AGENT_REQUIRED: 'topUpAgentOnly',
  TOPUP_CUSTOMER_REQUIRED: 'topUpCustomerRequired',
  WALLET_NOT_FOUND: 'topUpWalletNotFound',
  TOPUP_IDEMPOTENCY_KEY_REUSED: 'topUpKeyReused',
  SINGLE_PAYMENT_LIMIT: 'paymentLimit',
  PAYMENT_LIMIT_EXCEEDED: 'paymentLimit',
  AMOUNT_LIMIT_EXCEEDED: 'paymentLimit',
  TOO_MANY_PAYMENTS: 'tooManyPayments',
  PAYMENT_REJECTED: 'paymentRejected',
}

const failureCodeKeys: Record<PaymentFailureCode, MessageKey> = {
  BILLER_REFUSED: 'billerRefused',
  BILLER_ACCOUNT_NOT_FOUND: 'billerAccountNotFound',
  BILLER_AMOUNT_REJECTED: 'billerAmountRejected',
  BILLER_ACCOUNT_SUSPENDED: 'billerAccountSuspended',
  NOT_FOUND_AT_BILLER: 'notFoundAtBiller',
}

export function paymentFailureMessage(
  code: PaymentFailureCode | string | null | undefined,
): string | null {
  if (!code) return null
  const key = failureCodeKeys[code as PaymentFailureCode]
  return key ? en.errors[key] : null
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

/** Extracts field-level validation errors as `{ [field]: message }`. */
export function fieldErrorsMap(error: unknown): Record<string, string> {
  if (!(error instanceof AppError) || error.errors.length === 0) {
    return {}
  }

  const map: Record<string, string> = {}
  for (const item of error.errors) {
    if (!(item.field in map)) {
      map[item.field] = item.message
    }
  }
  return map
}

export function requestIdOf(error: unknown): string {
  if (error instanceof AppError) {
    return error.requestId
  }
  return ''
}

export interface ApiResult<T> {
  data?: T
  error?: unknown
  response: Response
}

export interface ApiCallResult<T> {
  data: T
  replayed: boolean
  requestId: string
}

/**
 * Turns an openapi-fetch result into data + metadata (`replayed`, `requestId`)
 * or a typed AppError/NetworkError.
 */
export async function callApiWithMeta<T>(
  run: () => Promise<ApiResult<T>>,
): Promise<ApiCallResult<T>> {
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

      const dataRecord = isRecord(result.data) ? result.data : null
      return {
        data: result.data,
        replayed: isIdempotencyReplayed(result.response),
        requestId: requestIdFrom(result.response, dataRecord),
      }
    }

    throw await appErrorFromResponse(result.response, result.error)
  } catch (error) {
    throw normalizeError(error)
  }
}

/**
 * Turns an openapi-fetch result into data or a typed error. Every feature API
 * call goes through here so components only ever see AppError or NetworkError.
 */
export async function callApi<T>(
  run: () => Promise<ApiResult<T>>,
): Promise<T> {
  const result = await callApiWithMeta(run)
  return result.data
}
