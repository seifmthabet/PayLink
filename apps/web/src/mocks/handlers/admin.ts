import { http } from 'msw'
import type { Biller, FeeRule } from '../../api/types'
import { addMoney, isValidAmount } from '../../lib/money'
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

const PERCENTAGE_PATTERN = /^(?:100(?:\.0{1,4})?|\d{1,2}(?:\.\d{1,4})?)$/

function billerView(biller: (typeof db.billers)[number]): Biller {
  return {
    id: biller.id,
    code: biller.code,
    name: biller.name,
    description: biller.description,
    isActive: biller.isActive,
  }
}

export const adminHandlers = [
  http.get('*/v1/admin/billers', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can list billers.')
    }

    const status = new URL(request.url).searchParams.get('status') ?? 'all'
    const filtered = db.billers.filter((biller) => {
      if (status === 'active') return biller.isActive !== false
      if (status === 'inactive') return biller.isActive === false
      return true
    })

    return ok(request, pageOf(request, filtered.map(billerView)))
  }),

  http.get('*/v1/admin/billers/:id', ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can view billers.')
    }

    const biller = db.billers.find((entry) => entry.id === String(params.id))
    if (!biller) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Biller not found.')
    }

    return ok(request, biller)
  }),

  http.post('*/v1/admin/billers/:id/enable', ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can enable billers.')
    }

    const biller = db.billers.find((entry) => entry.id === String(params.id))
    if (!biller) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Biller not found.')
    }

    biller.isActive = true
    return ok(request, billerView(biller))
  }),

  http.get('*/v1/admin/fee-rules', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can read fee rules.')
    }

    return ok(request, { data: db.feeRules })
  }),

  http.put('*/v1/admin/fee-rules/:id', async ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can edit fee rules.')
    }

    const index = db.feeRules.findIndex((rule) => rule.id === String(params.id))
    if (index < 0) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Fee rule not found.')
    }

    const body = await readJson<FeeRule>(request)
    if (!body) {
      return failValidation(request, 'body', 'A JSON body is required.')
    }

    const base = db.feeRules[index]
    let next: FeeRule

    if (body.type === 'fixed') {
      if (!isValidAmount(body.fixedAmount ?? '')) {
        return failValidation(
          request,
          'fixedAmount',
          'Enter a decimal with at most two places.',
        )
      }
      next = {
        id: base.id,
        billerCode: base.billerCode,
        serviceCode: base.serviceCode,
        type: 'fixed',
        fixedAmount: body.fixedAmount,
      }
    } else if (body.type === 'percentage') {
      const rate = body.percentage
      if (typeof rate !== 'string' || !PERCENTAGE_PATTERN.test(rate)) {
        return failValidation(
          request,
          'percentage',
          'Enter a percentage decimal string between 0 and 100.',
        )
      }
      if (!isValidAmount(body.minimumFee ?? '')) {
        return failValidation(
          request,
          'minimumFee',
          'Enter a decimal with at most two places.',
        )
      }
      next = {
        id: base.id,
        billerCode: base.billerCode,
        serviceCode: base.serviceCode,
        type: 'percentage',
        percentage: rate,
        minimumFee: body.minimumFee,
      }
    } else if (body.type === 'tiered') {
      if (!body.tiers || body.tiers.length === 0) {
        return failValidation(request, 'tiers', 'Add at least one tier.')
      }
      next = {
        id: base.id,
        billerCode: base.billerCode,
        serviceCode: base.serviceCode,
        type: 'tiered',
        tiers: body.tiers,
      }
    } else {
      return failValidation(request, 'type', 'Choose a fee type.')
    }

    db.feeRules[index] = next
    return ok(request, next)
  }),

  http.patch('*/v1/admin/billers/:id', async ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can edit billers.')
    }

    const biller = db.billers.find((entry) => entry.id === String(params.id))
    if (!biller) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Biller not found.')
    }

    const body = await readJson<{
      name?: string
      description?: string
      isActive?: boolean
    }>(request)
    if (!body) {
      return failValidation(request, 'body', 'A JSON body is required.')
    }

    if (body.name !== undefined) biller.name = body.name
    if (body.description !== undefined) biller.description = body.description
    if (body.isActive !== undefined) biller.isActive = body.isActive

    return ok(request, billerView(biller))
  }),

  http.post('*/v1/admin/billers/:id/disable', ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can disable billers.')
    }

    const biller = db.billers.find((entry) => entry.id === String(params.id))
    if (!biller) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Biller not found.')
    }

    biller.isActive = false
    return ok(request, billerView(biller))
  }),

  http.get('*/v1/admin/reports/daily-totals', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can read reports.')
    }

    const date = new URL(request.url).searchParams.get('date') ?? ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return failValidation(request, 'date', 'Use a YYYY-MM-DD date.')
    }

    const rows = db.payments.filter(
      (payment) => (payment.createdAt ?? '').slice(0, 10) === date,
    )

    let totalPaymentAmount = '0.00'
    let totalFees = '0.00'
    let totalCommissions = '0.00'
    const breakdown = new Map<
      string,
      {
        billerCode: string
        payments: number
        failures: number
        fees: string
        commissions: string
      }
    >()

    for (const payment of rows) {
      totalPaymentAmount = addMoney(
        totalPaymentAmount,
        payment.total ?? '0.00',
      )
      totalFees = addMoney(totalFees, payment.fee ?? '0.00')
      totalCommissions = addMoney(
        totalCommissions,
        payment.commission ?? '0.00',
      )

      const code = payment.billerCode ?? 'UNKNOWN'
      const entry = breakdown.get(code) ?? {
        billerCode: code,
        payments: 0,
        failures: 0,
        fees: '0.00',
        commissions: '0.00',
      }
      entry.payments += 1
      if (payment.status === 'FAILED') entry.failures += 1
      entry.fees = addMoney(entry.fees, payment.fee ?? '0.00')
      entry.commissions = addMoney(
        entry.commissions,
        payment.commission ?? '0.00',
      )
      breakdown.set(code, entry)
    }

    return ok(request, {
      date,
      currency: 'EGP',
      totalPayments: rows.length,
      completedPayments: rows.filter(
        (payment) => payment.status === 'COMPLETED',
      ).length,
      failedPayments: rows.filter((payment) => payment.status === 'FAILED')
        .length,
      totalPaymentAmount,
      totalFees,
      totalCommissions,
      billerBreakdown: [...breakdown.values()],
    })
  }),
]
