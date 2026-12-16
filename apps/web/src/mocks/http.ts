import { HttpResponse } from 'msw'
import type { JsonBodyType } from 'msw'
import type { UserRole } from '../api/types'
import { accountForToken } from './db'
import type { MockAccount } from './db'

function requestId(request: Request): string {
  return request.headers.get('x-request-id') ?? crypto.randomUUID()
}

function responseHeaders(id: string, replayed = false) {
  return {
    'X-Request-Id': id,
    ...(replayed ? { 'Idempotency-Replayed': 'true' } : {}),
  }
}

export function ok<T extends JsonBodyType>(
  request: Request,
  body: T,
  status = 200,
) {
  const id = requestId(request)
  return HttpResponse.json(body, {
    status,
    headers: responseHeaders(id),
  })
}

/** A response replayed verbatim from the idempotency store. */
export function respond<T extends JsonBodyType>(
  request: Request,
  body: T,
  status: number,
  options?: { replayed?: boolean },
) {
  const id = requestId(request)
  return HttpResponse.json(body, {
    status,
    headers: responseHeaders(id, options?.replayed),
  })
}

export function fail(
  request: Request,
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
) {
  const id = requestId(request)
  return HttpResponse.json(
    {
      code,
      message,
      ...(details ? { details } : {}),
      timestamp: new Date().toISOString(),
      requestId: id,
    },
    { status, headers: responseHeaders(id) },
  )
}

export function failValidation(
  request: Request,
  field: string,
  message: string,
) {
  const id = requestId(request)
  return HttpResponse.json(
    {
      code: 'VALIDATION_ERROR',
      message: 'The request has invalid fields.',
      errors: [{ field, message }],
      timestamp: new Date().toISOString(),
      requestId: id,
    },
    { status: 422, headers: responseHeaders(id) },
  )
}

export async function readJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T
  } catch {
    return null
  }
}

export function authenticated(request: Request): MockAccount | null {
  const header = request.headers.get('authorization')
  if (!header?.startsWith('Bearer ')) return null
  return accountForToken(header.slice('Bearer '.length))
}

export function hasRole(
  account: MockAccount,
  roles: UserRole[],
): boolean {
  return Boolean(account.user.role && roles.includes(account.user.role))
}

export function pageOf<T>(request: Request, rows: T[]) {
  const url = new URL(request.url)
  const requestedPage = parseInt(url.searchParams.get('page') ?? '1', 10)
  const requestedLimit = parseInt(url.searchParams.get('limit') ?? '20', 10)
  const page = requestedPage > 0 ? requestedPage : 1
  const limit = Math.min(100, requestedLimit > 0 ? requestedLimit : 20)
  const start = (page - 1) * limit
  const data = rows.slice(start, start + limit)

  return {
    data,
    pagination: {
      page,
      limit,
      totalItems: rows.length,
      totalPages: rows.length === 0 ? 0 : Math.ceil(rows.length / limit),
    },
  }
}
