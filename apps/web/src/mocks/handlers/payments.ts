import { http } from 'msw'
import type { Payment, PaymentDetail } from '../../api/types'
import type { MockAccount } from '../db'
import { db, findBiller } from '../db'
import { authenticated, fail, hasRole, ok, pageOf } from '../http'

function detailFor(payment: Payment, viewer: MockAccount): PaymentDetail {
  const biller = findBiller(payment.billerCode ?? '')
  const service = biller?.services?.find(
    (entry) => entry.code === payment.serviceCode,
  )
  const status = payment.status ?? 'UNKNOWN'
  const createdAt = payment.createdAt ?? new Date().toISOString()
  const updatedAt = payment.updatedAt ?? createdAt

  const history: NonNullable<PaymentDetail['history']> = [
    {
      id: null,
      toStatus: status,
      event: 'PAYMENT_CREATED',
      occurredAt: createdAt,
      note: null,
      actorId: null,
      metadata: {},
      persisted: false,
    },
  ]

  if (status !== 'INITIATED') {
    history.push({
      id: crypto.randomUUID(),
      fromStatus: 'INITIATED',
      toStatus: status,
      event: status === 'COMPLETED' ? 'BILLER_CONFIRMED' : 'BILLER_SENT',
      occurredAt: updatedAt,
      note: null,
      actorId: null,
      metadata: {},
      persisted: true,
    })
  }

  return {
    id: payment.id,
    reference: payment.reference,
    status,
    initiatedBy: payment.agentId ? 'agent' : 'customer',
    amount: payment.amount,
    fee: payment.fee,
    total: payment.total,
    currency: payment.currency,
    failureReason: payment.failureReason ?? null,
    agentId: payment.agentId ?? null,
    billerReference: null,
    biller: biller
      ? {
          id: biller.id,
          code: biller.code,
          name: biller.name,
          isActive: biller.isActive,
        }
      : null,
    service: service
      ? {
          id: service.id,
          name: service.name,
          isActive: service.isActive,
        }
      : null,
    createdAt,
    updatedAt,
    history,
    ledgerEntries: [],
    eventPublications: [],
    notifications: [],
    ...(viewer.user.role === 'customer'
      ? {}
      : { commission: payment.commission }),
    ...(viewer.user.role === 'support'
      ? { customerId: payment.customerId }
      : {}),
  }
}

function ownedBy(payment: Payment, account: MockAccount): boolean {
  if (account.user.role === 'agent') {
    return payment.agentId === account.user.id
  }
  return payment.customerId === account.user.id
}

export const paymentHandlers = [
  http.get('*/v1/payments', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['customer', 'agent'])) {
      return fail(request, 403, 'FORBIDDEN', 'This role cannot read payments.')
    }

    const status = new URL(request.url).searchParams.get('status')
    const rows = db.payments
      .filter((payment) => ownedBy(payment, account))
      .filter((payment) => !status || payment.status === status)
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))

    return ok(request, pageOf(request, rows))
  }),

  http.get('*/v1/payments/:reference', ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['customer', 'agent'])) {
      return fail(request, 403, 'FORBIDDEN', 'This role cannot read payments.')
    }

    const reference = String(params.reference)
    const payment = db.payments.find(
      (entry) => entry.reference === reference && ownedBy(entry, account),
    )
    if (!payment) {
      return fail(request, 404, 'NOT_FOUND', 'Payment not found.')
    }

    return ok(request, detailFor(payment, account))
  }),

  http.get('*/v1/support/payments/:reference', ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['support'])) {
      return fail(
        request,
        403,
        'FORBIDDEN',
        'Only support can look up any payment.',
      )
    }

    const reference = String(params.reference)
    const payment = db.payments.find((entry) => entry.reference === reference)
    if (!payment) {
      return fail(request, 404, 'NOT_FOUND', 'Payment not found.')
    }

    return ok(request, detailFor(payment, account))
  }),
]
