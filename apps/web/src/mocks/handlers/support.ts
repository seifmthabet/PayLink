import { http } from 'msw'
import { db } from '../db'
import {
  authenticated,
  fail,
  failValidation,
  hasRole,
  ok,
  readJson,
} from '../http'

export const supportHandlers = [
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
    if (reason.length < 3) {
      return failValidation(
        request,
        'reason',
        'A reason of at least 3 characters is required.',
      )
    }

    const target = db.accounts.find(
      (entry) => entry.user.id === String(params.id),
    )
    if (!target) {
      return fail(request, 404, 'NOT_FOUND', 'User not found.')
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
      return fail(request, 404, 'NOT_FOUND', 'User not found.')
    }

    target.user.status = 'active'
    return ok(request, target.user)
  }),
]
