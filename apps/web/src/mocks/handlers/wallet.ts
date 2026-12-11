import { http } from 'msw'
import { authenticated, fail, hasRole, ok, pageOf } from '../http'
import { db, walletFor } from '../db'

export const walletHandlers = [
  http.get('*/v1/wallet', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['customer', 'agent'])) {
      return fail(request, 403, 'FORBIDDEN', 'This role has no wallet.')
    }

    const wallet = walletFor(account.user.id ?? '')
    if (!wallet) {
      return fail(request, 404, 'NOT_FOUND', 'Wallet not found.')
    }

    return ok(request, wallet)
  }),

  http.get('*/v1/wallet/transactions', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['customer', 'agent'])) {
      return fail(request, 403, 'FORBIDDEN', 'This role has no wallet.')
    }

    const entries = db.transactions.get(account.user.id ?? '') ?? []
    return ok(request, pageOf(request, entries))
  }),
]
