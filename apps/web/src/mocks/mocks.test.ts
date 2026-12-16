import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loginRequest } from '../features/auth/api'
import { apiClient } from '../api/client'
import { saveToken } from '../features/auth/session'
import { handlers } from './handlers'

async function signIn(identifier: string) {
  const auth = await loginRequest({ identifier, password: 'password123' })
  saveToken(auth.accessToken ?? '')
  return auth.user
}

describe('MSW 1.1.0 contract parity', () => {
  it('enforces role boundaries on /v1/billers vs /v1/admin/billers', async () => {
    await signIn('admin@example.com')

    const publicRes = await apiClient.GET('/v1/billers')
    expect(publicRes.response.status).toBe(403)
    expect(publicRes.error).toMatchObject({ code: 'FORBIDDEN' })

    const adminRes = await apiClient.GET('/v1/admin/billers', {
      params: { query: { status: 'all' } },
    })
    expect(adminRes.response.status).toBe(200)
    expect(adminRes.data?.data?.length).toBeGreaterThan(0)
  })

  it('separates owner PaymentDetail from SupportPaymentDetail', async () => {
    await signIn('customer@example.com')
    const ownerRes = await apiClient.GET('/v1/payments/{reference}', {
      params: { path: { reference: 'PL-2026-00000042' } },
    })
    expect(ownerRes.response.status).toBe(200)
    expect(ownerRes.data).not.toHaveProperty('ledgerEntries')
    expect(ownerRes.data).not.toHaveProperty('eventPublications')
    expect(ownerRes.data).not.toHaveProperty('customerId')

    await signIn('support@example.com')
    const supportRes = await apiClient.GET('/v1/support/payments/{reference}', {
      params: { path: { reference: 'PL-2026-00000042' } },
    })
    expect(supportRes.response.status).toBe(200)
    expect(supportRes.data?.ledgerEntries?.length).toBeGreaterThan(0)
    expect(supportRes.data?.customerId).toBeTruthy()
  })

  it('includes direction, currency, and paymentReference on wallet transactions and sets Idempotency-Replayed', async () => {
    await signIn('customer@example.com')

    const txRes = await apiClient.GET('/v1/wallet/transactions')
    expect(txRes.response.status).toBe(200)
    const paymentTx = txRes.data?.data?.find((tx) => tx.type === 'payment')
    expect(paymentTx?.direction).toBe('debit')
    expect(paymentTx?.currency).toBe('EGP')
    expect(paymentTx?.paymentReference).toBe('PL-2026-00000042')

    const key = crypto.randomUUID()
    const first = await apiClient.POST('/v1/wallet/top-ups', {
      body: { amount: '50.00', method: 'card' },
      params: { header: { 'Idempotency-Key': key } },
    })
    expect(first.response.status).toBe(201)
    expect(first.response.headers.get('idempotency-replayed')).toBeNull()

    const replay = await apiClient.POST('/v1/wallet/top-ups', {
      body: { amount: '50.00', method: 'card' },
      params: { header: { 'Idempotency-Key': key } },
    })
    expect(replay.response.status).toBe(201)
    expect(replay.response.headers.get('idempotency-replayed')).toBe('true')

    const conflict = await apiClient.POST('/v1/wallet/top-ups', {
      body: { amount: '75.00', method: 'card' },
      params: { header: { 'Idempotency-Key': key } },
    })
    expect(conflict.response.status).toBe(409)
    expect(conflict.error).toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
      requestId: expect.any(String),
    })
    expect(conflict.response.headers.get('x-request-id')).toBeTruthy()
  })

  it('validates FeeRule.percentage as a 1.1.0 Percentage decimal string', async () => {
    await signIn('admin@example.com')

    const list = await apiClient.GET('/v1/admin/fee-rules')
    const percentageRule = list.data?.data?.find(
      (rule) => rule.type === 'percentage',
    )
    expect(percentageRule?.percentage).toBe('1.5')

    const updated = await apiClient.PUT('/v1/admin/fee-rules/{id}', {
      params: { path: { id: percentageRule?.id ?? '' } },
      body: {
        type: 'percentage',
        percentage: '2.25',
        minimumFee: '4.00',
      },
    })
    expect(updated.response.status).toBe(200)
    expect(updated.data?.percentage).toBe('2.25')
  })

  it('exposes 1.1.0 agent lookup, refund, notification, settings, reconciliation, and health endpoints', async () => {
    const health = await apiClient.GET('/health')
    expect(health.response.status).toBe(200)
    expect(health.data?.status).toBe('healthy')

    await signIn('agent@example.com')
    const lookup = await apiClient.GET('/v1/agent/customers/lookup', {
      params: { query: { identifier: 'CUST-1001' } },
    })
    expect(lookup.response.status).toBe(200)
    expect(lookup.data?.maskedPhone).toBe('•••••678')

    await signIn('customer@example.com')
    const notifications = await apiClient.GET('/v1/notifications')
    expect(notifications.response.status).toBe(200)

    const refundCreate = await apiClient.POST(
      '/v1/payments/{reference}/refund-requests',
      {
        params: { path: { reference: 'PL-2026-00000042' } },
        body: { reason: 'Duplicate charge test' },
      },
    )
    expect(refundCreate.response.status).toBe(201)

    const duplicateRefund = await apiClient.POST(
      '/v1/payments/{reference}/refund-requests',
      {
        params: { path: { reference: 'PL-2026-00000042' } },
        body: { reason: 'Another request' },
      },
    )
    expect(duplicateRefund.response.status).toBe(409)
    expect(duplicateRefund.error).toMatchObject({ code: 'REFUND_NOT_ALLOWED' })
  })

  it('implements every client-callable OpenAPI 1.1.0 operation with no extra mock endpoints', () => {
    const spec = JSON.parse(
      readFileSync(resolve(process.cwd(), 'openapi/openapi.json'), 'utf8'),
    ) as {
      paths: Record<string, Record<string, unknown>>
    }

    const httpMethods = new Set([
      'get',
      'post',
      'put',
      'patch',
      'delete',
      'options',
      'head',
      'trace',
    ])
    const expectedOps = new Set<string>()
    for (const [path, pathItem] of Object.entries(spec.paths)) {
      for (const method of Object.keys(pathItem)) {
        if (!httpMethods.has(method.toLowerCase())) continue
        // External webhook receiver called by TopUpNet, not the browser SPA
        if (method.toUpperCase() === 'POST' && path === '/v1/callbacks/topupnet') {
          continue
        }
        expectedOps.add(`${method.toUpperCase()} ${path}`)
      }
    }

    const normalizedHandlers = handlers.map((handler) => {
      const info = handler.info as { method: string; path: string }
      const normalizedPath = info.path
        .replace(/^\*/, '')
        .replace(/:([a-zA-Z0-9_]+)/g, '{$1}')
      return `${info.method.toUpperCase()} ${normalizedPath}`
    })

    const actualSet = new Set(normalizedHandlers)
    expect(actualSet.size).toBe(normalizedHandlers.length)
    expect(Array.from(actualSet).sort()).toEqual(Array.from(expectedOps).sort())
  })
})
