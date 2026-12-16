import { http } from 'msw'
import { db } from '../db'
import {
  authenticated,
  fail,
  failValidation,
  hasRole,
  ok,
  pageOf,
  readJson,
} from '../http'

export const supportHandlers = [
  http.get('*/v1/support/users', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['support'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only support can search users.')
    }

    const url = new URL(request.url)
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
    if (q.length < 3) {
      return failValidation(
        request,
        'q',
        'Search query must be at least 3 characters.',
      )
    }
    const status = url.searchParams.get('status')

    const rows = db.accounts
      .filter((entry) => {
        if (status && entry.user.status !== status) return false
        return (
          entry.identifier.toLowerCase().includes(q) ||
          (entry.user.name ?? '').toLowerCase().includes(q) ||
          (entry.user.email ?? '').toLowerCase().includes(q) ||
          (entry.user.phone ?? '').toLowerCase().includes(q)
        )
      })
      .map((entry) => entry.user)

    return ok(request, pageOf(request, rows))
  }),

  http.get('*/v1/support/payments', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['support'])) {
      return fail(
        request,
        403,
        'FORBIDDEN',
        'Only support can search payments.',
      )
    }

    const url = new URL(request.url)
    const customerId = url.searchParams.get('customerId')
    const status = url.searchParams.get('status')
    const from = url.searchParams.get('from')
    const to = url.searchParams.get('to')

    const rows = db.payments
      .filter((payment) => !customerId || payment.customerId === customerId)
      .filter((payment) => !status || payment.status === status)
      .filter((payment) => !from || (payment.createdAt ?? '') >= from)
      .filter((payment) => !to || (payment.createdAt ?? '') <= to)
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))

    return ok(request, pageOf(request, rows))
  }),

  http.post('*/v1/support/users/:id/block', async ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['support'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only support can block users.')
    }

    const body = await readJson<{ reason?: string }>(request)
    const reason = body?.reason?.trim() ?? ''
    if (reason.length < 3 || reason.length > 500) {
      return failValidation(
        request,
        'reason',
        'A reason of 3 to 500 characters is required.',
      )
    }

    const target = db.accounts.find(
      (entry) => entry.user.id === String(params.id),
    )
    if (!target) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'User not found.')
    }

    target.user.status = 'blocked'
    return ok(request, target.user)
  }),

  http.post('*/v1/support/users/:id/unblock', ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['support'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only support can unblock users.')
    }

    const target = db.accounts.find(
      (entry) => entry.user.id === String(params.id),
    )
    if (!target) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'User not found.')
    }

    target.user.status = 'active'
    return ok(request, target.user)
  }),
]
