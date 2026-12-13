import { http } from 'msw'
import type {
  BillerService,
  InquiryRequest,
  InquiryResponse,
  Payment,
  PaymentDetail,
} from '../../api/types'
import {
  addMoney,
  compareMoney,
  isValidAmount,
  normalize,
  subMoney,
} from '../../lib/money'
import type { MockAccount, MockInquiry, MockPaymentReplay } from '../db'
import {
  db,
  findBiller,
  nextInquirySequence,
  nextPaymentSequence,
  walletFor,
} from '../db'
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

const TOP_UP_BILLER = 'TOPUPNET'
const INQUIRY_TTL_MS = 5 * 60_000
const PROCESSING_COMPLETION_MS = 3_000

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
      toStatus: 'INITIATED',
      event: 'PAYMENT_CREATED',
      occurredAt: createdAt,
      note: null,
      actorId: null,
      metadata: {},
      persisted: false,
    },
  ]

  if (status !== 'INITIATED') {
    const event =
      status === 'COMPLETED'
        ? 'BILLER_CONFIRMED'
        : status === 'REJECTED'
          ? 'BILLER_REJECTED'
          : status === 'FAILED'
            ? 'BILLER_FAILED'
            : status === 'REFUNDED'
              ? 'REFUNDED'
              : status === 'FUNDS_HELD'
                ? 'FUNDS_HELD'
                : 'BILLER_SENT'

    history.push({
      id: crypto.randomUUID(),
      fromStatus: 'INITIATED',
      toStatus: status,
      event,
      occurredAt: updatedAt,
      note: null,
      actorId: null,
      metadata: {},
      persisted: true,
    })
  }

  const isSupport = viewer.user.role === 'support'
  const reference = payment.reference ?? ''
  const ledgerEntries: NonNullable<PaymentDetail['ledgerEntries']> = isSupport
    ? [
        {
          id: crypto.randomUUID(),
          reference,
          walletId: payment.customerId ?? crypto.randomUUID(),
          walletType: 'CUSTOMER',
          entryType: 'PAYMENT_DEBIT',
          bucket: 'AVAILABLE',
          amount: payment.total ?? '0.00',
          direction: 'debit',
          currency: payment.currency ?? 'EGP',
          description: 'Payment total',
          createdAt,
        },
        {
          id: crypto.randomUUID(),
          reference,
          walletId: crypto.randomUUID(),
          walletType: 'PLATFORM_FEE',
          entryType: 'FEE_CREDIT',
          bucket: 'AVAILABLE',
          amount: payment.fee ?? '0.00',
          direction: 'credit',
          currency: payment.currency ?? 'EGP',
          description: 'Service fee',
          createdAt: updatedAt,
        },
        {
          id: crypto.randomUUID(),
          reference,
          walletId: crypto.randomUUID(),
          walletType: 'BILLER_CLEARING',
          entryType: 'BILLER_CREDIT',
          bucket: 'AVAILABLE',
          amount: payment.amount ?? '0.00',
          direction: 'credit',
          currency: payment.currency ?? 'EGP',
          description: 'Bill amount for the biller',
          createdAt: updatedAt,
        },
      ]
    : []

  const notifications: NonNullable<PaymentDetail['notifications']> = isSupport
    ? [
        {
          id: crypto.randomUUID(),
          type: 'sms',
          title: 'Payment update',
          message: `Payment ${reference} is ${status.toLowerCase()}.`,
          status: 'sent',
          createdAt,
        },
        {
          id: crypto.randomUUID(),
          type: 'email',
          title: 'Receipt',
          message: `Receipt for ${reference}.`,
          status: 'undelivered',
          createdAt: updatedAt,
        },
      ]
    : []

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
    billerReference: db.paymentBillerReferences.get(payment.reference ?? '') ?? null,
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
    ledgerEntries,
    eventPublications: [],
    notifications,
    ...(viewer.user.role === 'customer'
      ? {}
      : { commission: payment.commission }),
    ...(isSupport ? { customerId: payment.customerId } : {}),
  }
}

function ownedBy(payment: Payment, account: MockAccount): boolean {
  if (account.user.role === 'agent') {
    return payment.agentId === account.user.id
  }
  return payment.customerId === account.user.id
}

function inputValue(
  inputs: Record<string, string>,
  name: string,
): string {
  return (inputs[name] ?? '').trim()
}

function catalogError(
  service: BillerService,
  inputs: Record<string, string>,
): { field: string; message: string } | null {
  for (const field of service.inputFields ?? []) {
    const value = inputValue(inputs, field.name)

    if (!value) {
      if (field.required) {
        return { field: field.name, message: 'This field is required.' }
      }
      continue
    }
    if (field.type === 'number' && !/^\d+$/.test(value)) {
      return { field: field.name, message: 'Use digits only.' }
    }
    const rules = field.validation
    if (rules?.minLength !== undefined && value.length < rules.minLength) {
      return {
        field: field.name,
        message: `Use at least ${rules.minLength} characters.`,
      }
    }
    if (rules?.maxLength !== undefined && value.length > rules.maxLength) {
      return {
        field: field.name,
        message: `Use at most ${rules.maxLength} characters.`,
      }
    }
    if (rules?.pattern) {
      let matches: boolean
      try {
        matches = new RegExp(rules.pattern).test(value)
      } catch {
        matches = true
      }
      if (!matches) {
        return {
          field: field.name,
          message: 'Use the format this biller expects.',
        }
      }
    }
  }

  return null
}

function billAmountFor(
  billerCode: string,
  serviceCode: string,
): { billAmount: string; serviceFee: string } {
  if (billerCode === 'ELECTROCO' && serviceCode === 'postpaid') {
    return { billAmount: '450.00', serviceFee: '5.00' }
  }
  if (billerCode === 'AQUACO') {
    return { billAmount: '120.00', serviceFee: '3.00' }
  }
  return { billAmount: '180.00', serviceFee: '5.00' }
}

function createInquiryRecord(
  body: InquiryRequest,
  billAmount: string,
  serviceFee: string,
): MockInquiry {
  const totalAmount = addMoney(billAmount, serviceFee)
  const billerReference = `BIL-${String(nextInquirySequence()).padStart(6, '0')}`
  const inquiryId = crypto.randomUUID()

  return {
    inquiryId,
    billerCode: body.billerCode,
    serviceCode: body.serviceCode,
    customerInputs: body.customerInputs,
    billAmount,
    serviceFee,
    totalAmount,
    billerReference,
    expiresAt: new Date(Date.now() + INQUIRY_TTL_MS).toISOString(),
  }
}

function inquiryBody(inquiry: MockInquiry): InquiryResponse {
  return {
    inquiryId: inquiry.inquiryId,
    billerCode: inquiry.billerCode,
    serviceCode: inquiry.serviceCode,
    billerReference: inquiry.billerReference,
    billAmount: inquiry.billAmount,
    serviceFee: inquiry.serviceFee,
    totalAmount: inquiry.totalAmount,
    currency: 'EGP',
    status: 'success',
    expiresAt: inquiry.expiresAt,
  }
}

function moveToHeld(ownerId: string, total: string): boolean {
  const wallet = walletFor(ownerId)
  if (!wallet) return true

  const available = wallet.availableBalance ?? '0.00'
  if (compareMoney(available, total) < 0) {
    return false
  }

  wallet.availableBalance = subMoney(available, total)
  wallet.heldBalance = addMoney(wallet.heldBalance ?? '0.00', total)
  wallet.updatedAt = new Date().toISOString()
  return true
}

function captureHold(ownerId: string, payment: Payment): void {
  const wallet = walletFor(ownerId)
  if (!wallet) return

  const total = payment.total ?? '0.00'
  wallet.heldBalance = subMoney(wallet.heldBalance ?? '0.00', total)
  wallet.totalBalance = subMoney(wallet.totalBalance ?? '0.00', total)
  wallet.updatedAt = new Date().toISOString()

  const entries = db.transactions.get(ownerId) ?? []
  entries.unshift({
    id: crypto.randomUUID(),
    type: 'payment',
    amount: total,
    status: 'completed',
    reference: payment.reference,
    description: `${payment.billerCode ?? 'Biller'} ${payment.serviceCode ?? ''}`.trim(),
    createdAt: new Date().toISOString(),
  })
  db.transactions.set(ownerId, entries)
}

function replayKey(userId: string, key: string): string {
  return `${userId}:${key}`
}

function replay(
  request: Request,
  stored: MockPaymentReplay,
): ReturnType<typeof respond> {
  return respond(
    request,
    stored.body as Record<string, unknown>,
    stored.status,
  )
}

function rejectedPayment(
  inquiry: MockInquiry,
  ownerId: string,
  status: Payment['status'],
  failureReason: string,
  reference: string,
): Payment {
  return {
    id: crypto.randomUUID(),
    reference,
    customerId: ownerId,
    billerCode: inquiry.billerCode,
    serviceCode: inquiry.serviceCode,
    amount: inquiry.billAmount,
    fee: inquiry.serviceFee,
    commission: '0.00',
    total: inquiry.totalAmount,
    currency: 'EGP',
    status,
    failureReason,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

export const paymentHandlers = [
  http.post('*/v1/payments/inquiries', async ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['customer', 'agent'])) {
      return fail(request, 403, 'FORBIDDEN', 'This role cannot inquire.')
    }

    const body = await readJson<InquiryRequest>(request)
    if (!body?.billerCode || !body.serviceCode || !body.customerInputs) {
      return failValidation(
        request,
        'inquiry',
        'billerCode, serviceCode and customerInputs are required.',
      )
    }

    const biller = findBiller(body.billerCode)
    if (!biller) {
      return fail(request, 404, 'NOT_FOUND', 'Biller not found.')
    }

    const service = biller.services?.find(
      (entry) => entry.code === body.serviceCode && entry.isActive !== false,
    )
    if (!service) {
      return failValidation(
        request,
        'serviceCode',
        'Choose an active service for this biller.',
      )
    }

    const invalid = catalogError(service, body.customerInputs)
    if (invalid) {
      return failValidation(request, invalid.field, invalid.message)
    }

    const topUp = biller.code?.toUpperCase() === TOP_UP_BILLER
    let billAmount: string
    let serviceFee: string

    if (topUp) {
      const rawAmount = inputValue(body.customerInputs, 'amount')
      if (!isValidAmount(rawAmount)) {
        return failValidation(
          request,
          'amount',
          'Enter a positive amount with at most two decimal places.',
        )
      }
      const amount = normalize(rawAmount)
      // Magic value for the daily-limit rejection; it deliberately skips the
      // service maximum so the rejection can be demonstrated.
      if (amount !== '9999.00') {
        if (
          service.minAmount &&
          compareMoney(amount, service.minAmount) < 0
        ) {
          return failValidation(
            request,
            'amount',
            'This amount is below the service minimum.',
          )
        }
        if (
          service.maxAmount &&
          compareMoney(amount, service.maxAmount) > 0
        ) {
          return failValidation(
            request,
            'amount',
            'This amount is above the service maximum.',
          )
        }
      }
      billAmount = amount
      serviceFee = '0.00'
    } else {
      const bill = billAmountFor(
        biller.code?.toUpperCase() ?? '',
        body.serviceCode,
      )
      billAmount = bill.billAmount
      serviceFee = bill.serviceFee
    }

    const inquiry = createInquiryRecord(body, billAmount, serviceFee)
    db.inquiries.set(inquiry.inquiryId, inquiry)

    return ok(request, inquiryBody(inquiry))
  }),

  http.post('*/v1/payments', async ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['customer', 'agent'])) {
      return fail(request, 403, 'FORBIDDEN', 'This role cannot pay.')
    }

    const idempotencyKey = request.headers.get('idempotency-key')?.trim()
    if (!idempotencyKey) {
      return fail(
        request,
        422,
        'IDEMPOTENCY_KEY_REQUIRED',
        'An Idempotency-Key header is required.',
      )
    }

    const body = await readJson<{ inquiryId?: string }>(request)
    if (!body?.inquiryId) {
      return failValidation(request, 'inquiryId', 'inquiryId is required.')
    }

    const userId = account.user.id ?? ''
    const scope = replayKey(userId, idempotencyKey)
    const stored = db.paymentReplays.get(scope)
    if (stored) {
      if (stored.requestHash !== body.inquiryId) {
        return fail(
          request,
          409,
          'IDEMPOTENCY_KEY_REUSED',
          'This key was already used with a different payment.',
        )
      }
      return replay(request, stored)
    }

    const inquiry = db.inquiries.get(body.inquiryId)
    if (!inquiry) {
      return fail(
        request,
        404,
        'INQUIRY_NOT_FOUND',
        'This inquiry no longer exists. Start the payment again.',
      )
    }
    if (Date.parse(inquiry.expiresAt) <= Date.now()) {
      return fail(
        request,
        409,
        'INQUIRY_EXPIRED',
        'This inquiry has expired. Check the bill again.',
      )
    }

    const meter = inputValue(inquiry.customerInputs, 'meterNumber')
    const topUpAmount = inputValue(inquiry.customerInputs, 'amount')
    const topUp = inquiry.billerCode.toUpperCase() === TOP_UP_BILLER
    const ownerId = userId
    const agentId = account.user.role === 'agent' ? userId : undefined
    const reference = `PL-2026-${String(nextPaymentSequence()).padStart(8, '0')}`

    const reject = (
      status: Payment['status'],
      failureReason: string,
      code: string,
      message: string,
    ) => {
      const payment = rejectedPayment(
        inquiry,
        ownerId,
        status,
        failureReason,
        reference,
      )
      const responseBody = {
        code,
        message,
        payment,
        timestamp: new Date().toISOString(),
      }
      db.paymentReplays.set(scope, {
        requestHash: body.inquiryId ?? '',
        status: 422,
        body: responseBody,
      })
      return respond(request, responseBody, 422)
    }

    if (topUp && topUpAmount === '9999.00') {
      return reject(
        'REJECTED',
        'This payment would exceed the daily limit.',
        'DAILY_LIMIT',
        'This payment would exceed your daily limit.',
      )
    }

    if (meter === '10000099') {
      return reject(
        'REJECTED',
        'The biller refused this meter.',
        'PAYMENT_REJECTED',
        'The biller refused this payment.',
      )
    }

    const processing = meter === '10000098'
    const failed = meter === '10000002'
    const refunded = meter === '10000003'
    const status: Payment['status'] = processing
      ? 'SENT_TO_BILLER'
      : failed
        ? 'FAILED'
        : refunded
          ? 'REFUNDED'
          : 'COMPLETED'

    if (!processing && !failed && !refunded) {
      if (!moveToHeld(ownerId, inquiry.totalAmount)) {
        return reject(
          'REJECTED',
          'The wallet does not have enough available funds.',
          'INSUFFICIENT_FUNDS',
          'The wallet does not have enough available funds.',
        )
      }
    }

    const now = new Date().toISOString()
    const payment: Payment = {
      id: crypto.randomUUID(),
      reference,
      customerId: ownerId,
      ...(agentId ? { agentId } : {}),
      billerCode: inquiry.billerCode,
      serviceCode: inquiry.serviceCode,
      amount: inquiry.billAmount,
      fee: inquiry.serviceFee,
      commission: '0.00',
      total: inquiry.totalAmount,
      currency: 'EGP',
      status,
      ...(failed || refunded
        ? {
            failureReason: failed
              ? 'The biller could not apply this payment.'
              : 'The biller returned this payment after it was applied.',
          }
        : {}),
      createdAt: now,
      updatedAt: now,
    }
    db.paymentBillerReferences.set(reference, inquiry.billerReference)

    if (processing) {
      if (!moveToHeld(ownerId, inquiry.totalAmount)) {
        return reject(
          'REJECTED',
          'The wallet does not have enough available funds.',
          'INSUFFICIENT_FUNDS',
          'The wallet does not have enough available funds.',
        )
      }
      const timer = setTimeout(() => {
        const current = db.payments.find((entry) => entry.id === payment.id)
        if (!current) return
        current.status = 'COMPLETED'
        current.updatedAt = new Date().toISOString()
        captureHold(ownerId, current)
      }, PROCESSING_COMPLETION_MS)
      db.paymentTimers.push(timer)
    } else if (status === 'COMPLETED') {
      captureHold(ownerId, payment)
    }

    db.payments.unshift(payment)
    const responseStatus = processing ? 202 : 200
    db.paymentReplays.set(scope, {
      requestHash: body.inquiryId,
      status: responseStatus,
      body: payment,
    })

    return ok(request, payment, responseStatus)
  }),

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
