import { http } from 'msw'
import type {
  AdminUserCreateRequest,
  BillerCreateRequest,
  CustomerLookup,
  Promotion,
  PromotionUpdateRequest,
  ReconciliationJob,
  RefundRequest,
  ServiceCreateRequest,
  ServiceUpdateRequest,
} from '../../api/types'
import { maskPhone } from '../../features/support/mask'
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
import { executeMockPayment } from './payments'

export const extendedHandlers = [
  http.get('*/health', ({ request }) =>
    ok(request, {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      checks: { database: 'up', rabbitmq: 'up' },
    }),
  ),

  http.get('*/v1/notifications', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['customer'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only customers can list notifications.')
    }

    const entries = db.notifications.get(account.user.id ?? '') ?? []
    const newestFirst = [...entries].sort((left, right) =>
      (right.createdAt ?? '').localeCompare(left.createdAt ?? ''),
    )
    return ok(request, pageOf(request, newestFirst))
  }),

  http.get('*/v1/agent/customers/lookup', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['agent'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only agents can look up customers.')
    }

    const identifier = (new URL(request.url).searchParams.get('identifier') ?? '').trim()
    if (identifier.length < 3) {
      return failValidation(request, 'identifier', 'Identifier must be at least 3 characters.')
    }

    const match = db.accounts.find(
      (entry) =>
        entry.user.role === 'customer' &&
        (entry.identifier === identifier || entry.user.phone === identifier),
    )
    if (!match || !match.user.id) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Customer not found.')
    }

    const payload: CustomerLookup = {
      id: match.user.id,
      name: match.user.name ?? '',
      maskedPhone: maskPhone(match.user.phone),
      verificationLevel: match.user.verificationLevel,
      status: match.user.status,
    }
    return ok(request, payload)
  }),

  http.post('*/v1/agent/payments', async ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['agent'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only agents can pay on behalf of a customer.')
    }

    const key = request.headers.get('idempotency-key')?.trim()
    if (!key) {
      return fail(request, 422, 'VALIDATION_ERROR', 'Idempotency-Key header is required.')
    }

    const body = await readJson<{ inquiryId?: string; customerId?: string }>(request)
    if (!body?.inquiryId || !body.customerId) {
      return failValidation(request, 'customerId', 'inquiryId and customerId are required.')
    }

    const customer = db.accounts.find(
      (entry) => entry.user.id === body.customerId && entry.user.role === 'customer',
    )
    if (!customer) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Customer not found.')
    }

    return executeMockPayment({
      request,
      actor: account,
      ownerId: body.customerId,
      customerStatus: customer.user.status,
      inquiryId: body.inquiryId,
      requestHash: `${body.inquiryId}:${body.customerId}`,
      idempotencyKey: key,
      agentId: account.user.id,
      commissionAmount: '2.50',
    })
  }),

  http.post('*/v1/payments/:reference/refund-requests', async ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['customer'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only customers can request refunds.')
    }

    const body = await readJson<{ reason?: string }>(request)
    const reason = body?.reason?.trim() ?? ''
    if (reason.length < 3 || reason.length > 500) {
      return failValidation(request, 'reason', 'Reason must be 3 to 500 characters.')
    }

    const payment = db.payments.find(
      (entry) =>
        entry.reference === String(params.reference) &&
        entry.customerId === account.user.id,
    )
    if (!payment) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Payment not found.')
    }
    if (
      payment.status !== 'COMPLETED' ||
      db.refundRequests.some(
        (req) => req.paymentReference === payment.reference && req.status === 'pending',
      )
    ) {
      return fail(request, 409, 'REFUND_NOT_ALLOWED', 'Refund is not allowed for this payment.')
    }

    const refund: RefundRequest = {
      id: crypto.randomUUID(),
      paymentReference: payment.reference,
      customerId: account.user.id,
      reason,
      amount: payment.total,
      status: 'pending',
      reviewNotes: null,
      reviewedAt: null,
      createdAt: new Date().toISOString(),
    }
    db.refundRequests.unshift(refund)
    return ok(request, refund, 201)
  }),

  http.get('*/v1/refund-requests', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['customer'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only customers can view their refund requests.')
    }

    const status = new URL(request.url).searchParams.get('status')
    const rows = db.refundRequests.filter(
      (req) => req.customerId === account.user.id && (!status || req.status === status),
    )
    return ok(request, pageOf(request, rows))
  }),

  http.get('*/v1/support/refund-requests', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['support'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only support can list refund requests.')
    }

    const status = new URL(request.url).searchParams.get('status') ?? 'pending'
    const rows = db.refundRequests.filter((req) => req.status === status)
    return ok(request, pageOf(request, rows))
  }),

  http.post('*/v1/support/refund-requests/:id/approve', ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['support'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only support can approve refunds.')
    }

    const refund = db.refundRequests.find((entry) => entry.id === String(params.id))
    if (!refund) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Refund request not found.')
    }
    if (refund.status !== 'pending') {
      return fail(request, 409, 'CONFLICT', 'Refund request was already reviewed.')
    }

    refund.status = 'approved'
    refund.reviewedBy = account.user.id
    refund.reviewedAt = new Date().toISOString()
    const targetPayment = db.payments.find(
      (entry) => entry.reference === refund.paymentReference,
    )
    if (targetPayment) {
      targetPayment.status = 'REFUNDED'
      targetPayment.updatedAt = refund.reviewedAt
    }
    return ok(request, refund)
  }),

  http.post('*/v1/support/refund-requests/:id/reject', async ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['support'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only support can reject refunds.')
    }

    const body = await readJson<{ reason?: string }>(request)
    const reason = body?.reason?.trim() ?? ''
    if (reason.length < 3 || reason.length > 500) {
      return failValidation(request, 'reason', 'Reason must be 3 to 500 characters.')
    }

    const refund = db.refundRequests.find((entry) => entry.id === String(params.id))
    if (!refund) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Refund request not found.')
    }
    if (refund.status !== 'pending') {
      return fail(request, 409, 'CONFLICT', 'Refund request was already reviewed.')
    }

    refund.status = 'rejected'
    refund.reviewNotes = reason
    refund.reviewedBy = account.user.id
    refund.reviewedAt = new Date().toISOString()
    return ok(request, refund)
  }),

  http.get('*/v1/support/reconciliation/items', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['support'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only support can list reconciliation items.')
    }

    const status = new URL(request.url).searchParams.get('status')
    const rows = db.reconciliationItems.filter(
      (item) => !status || item.status === status,
    )
    return ok(request, pageOf(request, rows))
  }),

  http.patch('*/v1/support/reconciliation/items/:id', async ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['support'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only support can update reconciliation items.')
    }

    const item = db.reconciliationItems.find((entry) => entry.id === String(params.id))
    if (!item) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Reconciliation item not found.')
    }

    const body = await readJson<{ status?: 'reviewed' | 'resolved'; notes?: string }>(request)
    if (!body?.status) {
      return failValidation(request, 'status', 'status is required.')
    }

    item.status = body.status
    if (body.notes !== undefined) item.notes = body.notes
    item.reviewedBy = account.user.id
    return ok(request, item)
  }),

  http.post('*/v1/admin/billers', async ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can create billers.')
    }

    const body = await readJson<BillerCreateRequest>(request)
    if (!body?.code?.trim() || !body.name?.trim()) {
      return failValidation(request, 'code', 'code and name are required.')
    }
    const normalizedCode = body.code.trim().toUpperCase()
    if (
      db.billers.some(
        (entry) => entry.code?.toUpperCase() === normalizedCode,
      )
    ) {
      return fail(request, 409, 'CONFLICT', 'A biller with that code already exists.')
    }

    const created = {
      id: crypto.randomUUID(),
      code: normalizedCode,
      name: body.name.trim(),
      description: body.description ?? '',
      isActive: body.isActive ?? true,
      services: [],
    }
    db.billers.push(created)
    return ok(request, {
      id: created.id,
      code: created.code,
      name: created.name,
      description: created.description,
      isActive: created.isActive,
    }, 201)
  }),

  http.post('*/v1/admin/billers/:id/services', async ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can create services.')
    }

    const biller = db.billers.find((entry) => entry.id === String(params.id))
    if (!biller) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Biller not found.')
    }

    const body = await readJson<ServiceCreateRequest>(request)
    if (!body?.code || !body.name) {
      return failValidation(request, 'code', 'code and name are required.')
    }

    const service = {
      id: crypto.randomUUID(),
      code: body.code,
      name: body.name,
      minAmount: body.minAmount,
      maxAmount: body.maxAmount,
      amountMode: body.amountMode ?? 'fixed',
      inputFields: body.inputFields ?? [],
      isActive: body.isActive ?? true,
    }
    biller.services = [...(biller.services ?? []), service]
    return ok(request, service, 201)
  }),

  http.patch('*/v1/admin/services/:id', async ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can update services.')
    }

    const body = await readJson<ServiceUpdateRequest>(request)
    for (const biller of db.billers) {
      const service = biller.services?.find((entry) => entry.id === String(params.id))
      if (service) {
        Object.assign(service, body ?? {})
        return ok(request, service)
      }
    }
    return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Service not found.')
  }),

  http.get('*/v1/admin/users', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can list users.')
    }

    const url = new URL(request.url)
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
    const role = url.searchParams.get('role')
    const status = url.searchParams.get('status')

    const rows = db.accounts
      .filter((entry) => !role || entry.user.role === role)
      .filter((entry) => !status || entry.user.status === status)
      .filter(
        (entry) =>
          !q ||
          entry.identifier.toLowerCase().includes(q) ||
          (entry.user.name ?? '').toLowerCase().includes(q) ||
          (entry.user.email ?? '').toLowerCase().includes(q) ||
          (entry.user.phone ?? '').toLowerCase().includes(q),
      )
      .map((entry) => entry.user)

    return ok(request, pageOf(request, rows))
  }),

  http.post('*/v1/admin/users', async ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can create staff users.')
    }

    const body = await readJson<AdminUserCreateRequest>(request)
    if (
      !body?.name?.trim() ||
      !body.email?.trim() ||
      !body.phone?.trim() ||
      !body.identifier?.trim() ||
      !body.password ||
      body.password.length < 8 ||
      !body.role
    ) {
      return failValidation(
        request,
        'email',
        'Valid name, email, phone, identifier, role, and 8+ char password are required.',
      )
    }
    if (db.accounts.some((entry) => entry.identifier === body.identifier.trim())) {
      return fail(request, 409, 'IDENTIFIER_TAKEN', 'Identifier already exists.')
    }

    const user = {
      id: crypto.randomUUID(),
      name: body.name,
      email: body.email,
      phone: body.phone,
      role: body.role,
      verificationLevel: 'verified' as const,
      status: 'active' as const,
      createdAt: new Date().toISOString(),
    }
    db.accounts.push({ identifier: body.identifier, password: body.password, user })
    return ok(request, user, 201)
  }),

  http.post('*/v1/admin/users/:id/verification', async ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can verify users.')
    }

    const target = db.accounts.find((entry) => entry.user.id === String(params.id))
    if (!target) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'User not found.')
    }

    const body = await readJson<{ level?: 'basic' | 'verified' }>(request)
    if (body?.level !== 'basic' && body?.level !== 'verified') {
      return failValidation(request, 'level', 'level must be basic or verified.')
    }
    target.user.verificationLevel = body.level
    return ok(request, target.user)
  }),

  http.get('*/v1/admin/promotions', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can list promotions.')
    }
    return ok(request, pageOf(request, db.promotions))
  }),

  http.post('*/v1/admin/promotions', async ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can create promotions.')
    }

    const body = await readJson<Promotion>(request)
    if (!body?.billerCode || !body.startsAt || !body.endsAt) {
      return failValidation(request, 'billerCode', 'billerCode, startsAt, and endsAt are required.')
    }
    if (Date.parse(body.endsAt) <= Date.parse(body.startsAt)) {
      return failValidation(request, 'endsAt', 'End time must be after start time.')
    }

    const created: Promotion = {
      id: crypto.randomUUID(),
      billerCode: body.billerCode,
      startsAt: body.startsAt,
      endsAt: body.endsAt,
      isActive: body.isActive ?? true,
    }
    db.promotions.unshift(created)
    return ok(request, created, 201)
  }),

  http.patch('*/v1/admin/promotions/:id', async ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can update promotions.')
    }

    const promo = db.promotions.find((entry) => entry.id === String(params.id))
    if (!promo) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Promotion not found.')
    }

    const body = await readJson<PromotionUpdateRequest>(request)
    Object.assign(promo, body ?? {})
    return ok(request, promo)
  }),

  http.get('*/v1/admin/settings', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can read settings.')
    }
    return ok(request, { data: db.settings })
  }),

  http.put('*/v1/admin/settings/:key', async ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can update settings.')
    }

    const setting = db.settings.find((entry) => entry.key === String(params.key))
    if (!setting) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Setting not found.')
    }

    const body = await readJson<{ value?: string | number | boolean }>(request)
    if (body?.value === undefined) {
      return failValidation(request, 'value', 'value is required.')
    }
    setting.value = body.value
    setting.updatedAt = new Date().toISOString()
    setting.updatedBy = account.user.id ?? null
    return ok(request, setting)
  }),

  http.post('*/v1/admin/reconciliation/run', async ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can run reconciliation.')
    }

    const body = await readJson<{ businessDate?: string }>(request)
    if (!body?.businessDate) {
      return failValidation(request, 'businessDate', 'businessDate is required.')
    }

    const job: ReconciliationJob = {
      id: crypto.randomUUID(),
      businessDate: body.businessDate,
      status: 'queued',
      createdAt: new Date().toISOString(),
      itemsFound: 0,
      itemsFlagged: 0,
      completedAt: null,
      errorMessage: null,
    }
    db.reconciliationJobs.unshift(job)
    return ok(request, job, 202)
  }),

  http.get('*/v1/admin/reconciliation/jobs', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can list reconciliation jobs.')
    }
    return ok(request, pageOf(request, db.reconciliationJobs))
  }),

  http.get('*/v1/admin/reconciliation/jobs/:id', ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can view reconciliation jobs.')
    }

    const job = db.reconciliationJobs.find((entry) => entry.id === String(params.id))
    if (!job) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Reconciliation job not found.')
    }
    return ok(request, job)
  }),

  http.get('*/v1/admin/audit-log', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['admin'])) {
      return fail(request, 403, 'FORBIDDEN', 'Only admins can read audit logs.')
    }

    const url = new URL(request.url)
    const actorId = url.searchParams.get('actorId')?.trim() ?? ''
    const action = (url.searchParams.get('action') ?? '').trim().toLowerCase()
    const from = url.searchParams.get('from') ?? ''
    const to = url.searchParams.get('to') ?? ''

    const rows = db.auditLogs
      .filter((entry) => !actorId || entry.actorId === actorId)
      .filter(
        (entry) =>
          !action || (entry.action ?? '').toLowerCase().includes(action),
      )
      .filter((entry) => !from || (entry.createdAt ?? '') >= from)
      .filter((entry) => !to || (entry.createdAt ?? '') <= to)
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))

    return ok(request, pageOf(request, rows))
  }),
]
