import { http } from 'msw'
import type { TopUp } from '../../api/types'
import { addMoney, isValidAmount, normalize } from '../../lib/money'
import {
  authenticated,
  fail,
  failValidation,
  hasRole,
  ok,
  pageOf,
  readJson,
  respond,
} from '../http'
import { db, walletFor } from '../db'

interface TopUpBody {
  amount?: string
  method?: string
  customerId?: string
  cardToken?: string
}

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
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Wallet not found.')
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
    const newestFirst = [...entries].sort((left, right) =>
      (right.createdAt ?? '').localeCompare(left.createdAt ?? ''),
    )
    return ok(request, pageOf(request, newestFirst))
  }),

  /**
   * Mock top-ups mirror the contract's happy path. The real API currently
   * rejects card top-ups until a payment provider is configured; tests cover
   * that error path by overriding this handler.
   */
  http.post('*/v1/wallet/top-ups', async ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['customer', 'agent'])) {
      return fail(request, 403, 'FORBIDDEN', 'This role has no wallet.')
    }

    const idempotencyKey = request.headers.get('idempotency-key')?.trim()
    if (!idempotencyKey) {
      return fail(
        request,
        422,
        'VALIDATION_ERROR',
        'An Idempotency-Key header is required.',
      )
    }

    const body = await readJson<TopUpBody>(request)
    if (!body) {
      return failValidation(request, 'body', 'A JSON body is required.')
    }

    if (body.method !== 'card' && body.method !== 'agent_cash') {
      return failValidation(
        request,
        'method',
        'Choose the card or agent_cash method.',
      )
    }

    const amount = body.amount?.trim() ?? ''
    if (!isValidAmount(amount)) {
      return failValidation(
        request,
        'amount',
        'Enter a positive amount with at most two decimal places.',
      )
    }
    const normalized = normalize(amount)
    const method = body.method
    const customerId = body.customerId?.trim() ?? ''

    if (method === 'card' && customerId) {
      return failValidation(
        request,
        'customerId',
        'customerId must be omitted for customer top-ups.',
      )
    }

    if (method === 'agent_cash') {
      if (!hasRole(account, ['agent'])) {
        return fail(
          request,
          422,
          'TOPUP_AGENT_REQUIRED',
          'Only an authenticated agent can submit an agent cash top-up.',
        )
      }
      if (!customerId) {
        return fail(
          request,
          422,
          'TOPUP_CUSTOMER_REQUIRED',
          'customerId is required for an agent cash top-up.',
        )
      }
    }

    const ownerId =
      method === 'agent_cash' ? customerId : (account.user.id ?? '')
    const wallet = walletFor(ownerId)
    if (!wallet) {
      return fail(
        request,
        404,
        'RESOURCE_NOT_FOUND',
        'The wallet for that customer could not be found.',
      )
    }

    const fingerprint = `${account.user.id ?? ''}:${idempotencyKey}`
    const existing = db.topUps.get(fingerprint)
    if (existing) {
      if (
        existing.ownerId !== ownerId ||
        existing.amount !== normalized ||
        existing.method !== method
      ) {
        return fail(
          request,
          409,
          'IDEMPOTENCY_KEY_REUSED',
          'The idempotency key was reused with a different top-up.',
        )
      }
      return respond(request, existing.topUp, 201, { replayed: true })
    }

    const now = new Date().toISOString()
    const reference = `TU-${now.slice(0, 4)}-${String(
      db.topUps.size + 1,
    ).padStart(6, '0')}`

    const topUp: TopUp = {
      id: crypto.randomUUID(),
      reference,
      amount: normalized,
      method,
      status: 'completed',
      createdAt: now,
    }

    db.topUps.set(fingerprint, {
      ownerId,
      amount: normalized,
      method,
      topUp,
    })

    db.wallets.set(ownerId, {
      ...wallet,
      availableBalance: addMoney(
        wallet.availableBalance ?? '0.00',
        normalized,
      ),
      totalBalance: addMoney(
        wallet.totalBalance ?? wallet.availableBalance ?? '0.00',
        normalized,
      ),
      updatedAt: now,
    })

    const entries = db.transactions.get(ownerId) ?? []
    db.transactions.set(ownerId, [
      {
        id: crypto.randomUUID(),
        type: 'top_up',
        direction: 'credit',
        amount: normalized,
        currency: 'EGP',
        status: 'completed',
        reference,
        paymentReference: null,
        description:
          method === 'card' ? 'Card top-up' : 'Cash top-up',
        createdAt: now,
      },
      ...entries,
    ])

    return ok(request, topUp, 201)
  }),
]
