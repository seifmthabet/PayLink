import { describe, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import { HttpResponse, http } from 'msw'
import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { UserEvent } from '@testing-library/user-event'
import type { Payment } from '../api/types'
import { en } from '../i18n/en'
import { db, walletFor } from '../mocks/db'
import { ok } from '../mocks/http'
import { server } from '../test/server'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'

const strings = en.pages.pay
const outcome = strings.outcome
const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111'
const AGENT_ID = '22222222-2222-4222-8222-222222222222'

function paymentRequests(spy: MockInstance<typeof fetch>): Request[] {
  return spy.mock.calls
    .map(([input]) => input)
    .filter(
      (input): input is Request =>
        input instanceof Request &&
        (new URL(input.url).pathname === '/v1/payments' ||
          new URL(input.url).pathname === '/v1/agent/payments'),
    )
}

async function renderPay() {
  await authenticateAs('customer@example.com')
  renderApp(['/pay'])
  await screen.findByRole('heading', { name: strings.title })
}

async function openPrepaid(user: UserEvent) {
  await user.click(
    await screen.findByRole('radio', { name: /ElectroCo/ }),
  )
  await user.click(
    await screen.findByRole('radio', { name: /Prepaid meter/ }),
  )
  await user.click(screen.getByRole('button', { name: strings.continue }))
  await screen.findByRole('heading', { name: strings.detailsTitle })
}

async function reachReview(user: UserEvent, meter = '10000001') {
  await openPrepaid(user)
  const input = await screen.findByLabelText(/Meter number/)
  await user.type(input, meter)
  await user.click(screen.getByRole('button', { name: strings.continue }))
  await screen.findByRole('heading', { name: strings.reviewTitle })
}

async function reachTopUpReview(user: UserEvent, amount: string) {
  await user.click(
    await screen.findByRole('radio', { name: /TopUpNet/ }),
  )
  await user.click(
    await screen.findByRole('radio', { name: /Mobile top-up/ }),
  )
  await user.click(screen.getByRole('button', { name: strings.continue }))
  const phone = await screen.findByLabelText(/Mobile number/)
  await user.type(phone, '01012345678')
  const amountInput = await screen.findByLabelText(/Top-up amount/)
  await user.type(amountInput, amount)
  await user.click(screen.getByRole('button', { name: strings.continue }))
  await screen.findByRole('heading', { name: strings.reviewTitle })
}

async function payAndWait(user: UserEvent, title: string) {
  await user.click(screen.getByRole('button', { name: strings.payNow }))
  await screen.findByRole('heading', { name: title })
}

function completedPayment(): Payment {
  return {
    id: crypto.randomUUID(),
    reference: 'PL-2026-00009999',
    customerId: '11111111-1111-4111-8111-111111111111',
    billerCode: 'ELECTROCO',
    serviceCode: 'prepaid',
    amount: '180.00',
    fee: '5.00',
    commission: '0.00',
    total: '185.00',
    currency: 'EGP',
    status: 'COMPLETED',
    createdAt: '2026-01-10T10:00:00.000Z',
    updatedAt: '2026-01-10T10:00:00.000Z',
  }
}

describe('PayPage', () => {
  it('renders the catalog fields and validates them before inquiring', async () => {
    const user = userEvent.setup()
    await renderPay()
    await openPrepaid(user)

    await user.click(screen.getByRole('button', { name: strings.continue }))
    expect(
      await screen.findByText(strings.validation.required),
    ).toBeInTheDocument()

    const input = screen.getByLabelText(/Meter number/)
    await user.clear(input)
    await user.type(input, '123')
    await user.click(screen.getByRole('button', { name: strings.continue }))
    expect(
      await screen.findByText(strings.validation.tooShort(6)),
    ).toBeInTheDocument()

    await user.clear(input)
    await user.type(input, '10000001')
    await user.click(screen.getByRole('button', { name: strings.continue }))

    expect(
      await screen.findByRole('heading', { name: strings.reviewTitle }),
    ).toBeInTheDocument()
  })

  it('shows the bill, fee and total with an expiry time', async () => {
    const user = userEvent.setup()
    await renderPay()
    await reachReview(user)

    expect(screen.getByText('EGP 180.00')).toBeInTheDocument()
    expect(screen.getByText('EGP 5.00')).toBeInTheDocument()
    expect(screen.getByText('EGP 185.00')).toBeInTheDocument()
    expect(await screen.findByText('EGP 350.00')).toBeInTheDocument()
    expect(await screen.findByText('EGP 165.00')).toBeInTheDocument()
    expect(
      screen.getByText(new RegExp(strings.validUntil)),
    ).toBeInTheDocument()
  })

  it('sends one request with one key when Pay is double clicked', async () => {
    const user = userEvent.setup()
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await renderPay()
    await reachReview(user)

    const before = db.payments.length
    const payButton = screen.getByRole('button', { name: strings.payNow })

    await act(async () => {
      payButton.click()
      payButton.click()
    })

    expect(
      await screen.findByRole('heading', { name: outcome.completedTitle }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('status', { name: outcome.completedTitle }),
    ).toHaveFocus()
    expect(db.payments.length).toBe(before + 1)

    const requests = paymentRequests(fetchSpy)
    expect(requests).toHaveLength(1)
    expect(requests[0].headers.get('idempotency-key')).toBeTruthy()
  })

  it('creates a new key after the amount changes', async () => {
    const user = userEvent.setup()
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await renderPay()

    await reachTopUpReview(user, '50.00')
    await payAndWait(user, outcome.completedTitle)

    await user.click(
      screen.getByRole('button', { name: outcome.startOver }),
    )
    await reachTopUpReview(user, '75.00')
    await payAndWait(user, outcome.completedTitle)

    const keys = paymentRequests(fetchSpy).map((request) =>
      request.headers.get('idempotency-key'),
    )
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBeTruthy()
    expect(keys[1]).toBeTruthy()
    expect(keys[1]).not.toBe(keys[0])
  })

  it('shows a completed payment with its receipt', async () => {
    const user = userEvent.setup()
    await renderPay()
    await reachReview(user)
    await payAndWait(user, outcome.completedTitle)

    expect(screen.getByText(outcome.completedDescription)).toBeInTheDocument()
    expect(screen.getByText('EGP 180.00')).toBeInTheDocument()
    expect(screen.getByText('EGP 185.00')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: outcome.viewPayment }),
    ).toBeInTheDocument()
  })

  it.each([
    ['10000002', outcome.failedTitle, 'The biller could not apply this payment.'],
    ['10000003', outcome.refundedTitle, 'The biller returned this payment after it was applied.'],
  ])(
    'shows the failed and refunded outcomes for meter %s',
    async (meter, title, reason) => {
      const user = userEvent.setup()
      await renderPay()
      await reachReview(user, meter)
      await payAndWait(user, title)

      expect(screen.getByText(reason)).toBeInTheDocument()
      expect(screen.getByText(outcome.moneyReturned)).toBeInTheDocument()
    },
  )

  it('explains a refused payment and shows the request id', async () => {
    const user = userEvent.setup()
    await renderPay()
    await reachReview(user, '10000099')
    await payAndWait(user, outcome.rejectedTitle)

    expect(screen.getByText(en.errors.paymentRejected)).toBeInTheDocument()
    expect(screen.getByText(outcome.nothingCharged)).toBeInTheDocument()
    expect(screen.getByText(outcome.requestId)).toBeInTheDocument()
    expect(db.payments).toHaveLength(2)
  })

  it('rejects the magic 9999.00 top-up with the daily limit', async () => {
    const user = userEvent.setup()
    await renderPay()
    await reachTopUpReview(user, '9999.00')
    await payAndWait(user, outcome.rejectedTitle)

    expect(screen.getByText(en.errors.dailyLimit)).toBeInTheDocument()
    expect(screen.getByText(outcome.nothingCharged)).toBeInTheDocument()
  })

  it('shows processing for a 202 and reaches Paid on the detail page', async () => {
    const user = userEvent.setup()
    await renderPay()
    await reachReview(user, '10000098')
    await user.click(screen.getByRole('button', { name: strings.payNow }))

    expect(await screen.findByText(outcome.processing)).toBeInTheDocument()
    expect(screen.getByText(/PL-2026-/)).toBeInTheDocument()

    expect(
      await screen.findByRole(
        'heading',
        { name: /^Payment PL-2026-/ },
        { timeout: 4_000 },
      ),
    ).toBeInTheDocument()

    // The mock completes the held payment after a few seconds; the detail page
    // polls it into "Paid" without a reload or a second visit.
    expect(
      await screen.findByText(
        en.pages.paymentDetail.status.completed.explanation,
        {},
        { timeout: 6_000 },
      ),
    ).toBeInTheDocument()
    expect(
      screen.getAllByText(en.pages.paymentDetail.status.completed.label).length,
    ).toBeGreaterThan(0)
  })

  it('keeps the same key when a network failure is retried', async () => {
    const user = userEvent.setup()
    let attempts = 0

    server.use(
      http.post('*/v1/payments', ({ request }) => {
        attempts += 1
        if (attempts === 1) {
          return HttpResponse.error()
        }
        return ok(request, completedPayment())
      }),
    )

    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await renderPay()
    await reachReview(user)
    await user.click(screen.getByRole('button', { name: strings.payNow }))

    expect(
      await screen.findByRole('heading', { name: outcome.networkTitle }),
    ).toBeInTheDocument()
    expect(screen.getByText(en.errors.paymentNetwork)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: outcome.tryAgain }))
    expect(
      await screen.findByRole('heading', { name: outcome.completedTitle }),
    ).toBeInTheDocument()

    const keys = paymentRequests(fetchSpy).map((request) =>
      request.headers.get('idempotency-key'),
    )
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBeTruthy()
    expect(keys[1]).toBe(keys[0])
  })

  it('checks the bill again when the inquiry has expired', async () => {
    const user = userEvent.setup()
    const oldId = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'
    const newId = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb'
    let inquiryCalls = 0
    let sentInquiryId: string | null = null

    server.use(
      http.post('*/v1/payments', async ({ request }) => {
        const body = (await request.clone().json()) as {
          inquiryId?: string
        }
        sentInquiryId = body.inquiryId ?? null
        return ok(request, completedPayment())
      }),
      http.post('*/v1/payments/inquiries', ({ request }) => {
        inquiryCalls += 1
        const expired = inquiryCalls === 1
        const inquiryId = expired ? oldId : newId
        const record = {
          inquiryId,
          billerCode: 'ELECTROCO',
          serviceCode: 'prepaid',
          customerInputs: { meterNumber: '10000001' },
          amountMode: 'fixed' as const,
          billAmount: expired ? '180.00' : '190.00',
          serviceFee: '5.00',
          totalAmount: expired ? '185.00' : '195.00',
          billerReference: 'BIL-000001',
          expiresAt: expired
            ? new Date(Date.now() - 60_000).toISOString()
            : new Date(Date.now() + 300_000).toISOString(),
        }
        db.inquiries.set(inquiryId, record)

        return ok(request, {
          ...record,
          currency: 'EGP',
          status: 'success' as const,
        })
      }),
    )

    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await renderPay()
    await reachReview(user)

    expect(screen.getByText('EGP 185.00')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: strings.payNow }))

    expect(
      await screen.findByText(strings.priceRefreshed),
    ).toBeInTheDocument()
    expect(screen.getByText('EGP 195.00')).toBeInTheDocument()
    expect(inquiryCalls).toBe(2)
    expect(paymentRequests(fetchSpy)).toHaveLength(0)

    await payAndWait(user, outcome.completedTitle)

    expect(paymentRequests(fetchSpy)).toHaveLength(1)
    expect(sentInquiryId).toBe(newId)
  })

  it('communicates UNKNOWN state honestly without encouraging duplicate submission', async () => {
    const user = userEvent.setup()
    server.use(
      http.post('*/v1/payments', ({ request }) =>
        ok(request, {
          ...completedPayment(),
          status: 'UNKNOWN',
        }),
      ),
    )

    await renderPay()
    await reachReview(user)
    await payAndWait(user, outcome.unknownTitle)

    expect(screen.getByText(outcome.unknownDescription)).toBeInTheDocument()
    expect(screen.getByText(outcome.unknownNote)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: outcome.tryAgain }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: outcome.viewPayment }),
    ).toBeInTheDocument()
  })

  it('preserves rejected payment reference from 422 PaymentError and handles replay + 409 in-progress', async () => {
    const user = userEvent.setup()
    let phase: 'in_progress' | 'replay' = 'in_progress'
    const keys: string[] = []

    await renderPay()
    await reachReview(user, '10000099')
    await payAndWait(user, outcome.rejectedTitle)

    expect(screen.getByText(/PL-2026-/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: outcome.startOver }))

    server.use(
      http.post('*/v1/payments', ({ request }) => {
        keys.push(request.headers.get('idempotency-key') ?? '')
        if (phase === 'in_progress') {
          return HttpResponse.json(
            {
              code: 'REQUEST_IN_PROGRESS',
              message: 'Still processing.',
              requestId: 'req-in-prog-1',
            },
            { status: 409 },
          )
        }
        return HttpResponse.json(completedPayment(), {
          status: 200,
          headers: { 'Idempotency-Replayed': 'true' },
        })
      }),
    )

    await reachReview(user)
    await user.click(screen.getByRole('button', { name: strings.payNow }))

    expect(
      await screen.findByRole('heading', { name: outcome.inProgressTitle }),
    ).toBeInTheDocument()
    expect(screen.getByText('req-in-prog-1')).toBeInTheDocument()

    phase = 'replay'
    await user.click(screen.getByRole('button', { name: outcome.tryAgain }))

    expect(
      await screen.findByRole('heading', { name: outcome.completedTitle }),
    ).toBeInTheDocument()
    expect(screen.getByText(outcome.replayedNote)).toBeInTheDocument()
    expect(keys).toHaveLength(2)
    expect(keys[1]).toBe(keys[0])
  })

  it('uses service.amountMode and InputField definitions without hardcoding biller codes', async () => {
    const user = userEvent.setup()
    const capturedInquiries: Array<Record<string, unknown>> = []

    db.billers.push({
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      code: 'MOBILEPAY',
      name: 'MobilePay',
      description: 'Flexible mobile recharge.',
      isActive: true,
      services: [
        {
          id: 'eeeeeeee-1111-4111-8111-eeeeeeeeeeee',
          code: 'flex_recharge',
          name: 'Flexible recharge',
          minAmount: '15.00',
          maxAmount: '500.00',
          amountMode: 'open',
          isActive: true,
          inputFields: [
            {
              name: 'subscriberPin',
              label: 'Subscriber PIN',
              type: 'number',
              required: true,
              validation: {
                minLength: 4,
                maxLength: 6,
                pattern: '^\\d+$',
              },
            },
          ],
        },
      ],
    })

    server.use(
      http.post('*/v1/payments/inquiries', async ({ request }) => {
        const body = (await request.clone().json()) as Record<string, unknown>
        capturedInquiries.push(body)
        return ok(request, {
          inquiryId: crypto.randomUUID(),
          billerCode: String(body.billerCode ?? ''),
          serviceCode: String(body.serviceCode ?? ''),
          billerReference: 'BIL-FLEX-1',
          amountMode: body.billerCode === 'MOBILEPAY' ? 'open' : 'fixed',
          billAmount:
            typeof body.amount === 'string' ? body.amount : '180.00',
          serviceFee: '2.00',
          totalAmount:
            typeof body.amount === 'string' ? '52.00' : '182.00',
          currency: 'EGP',
          status: 'success' as const,
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
        })
      }),
    )

    await renderPay()

    // Fixed service omits InquiryRequest.amount
    await reachReview(user)
    expect(capturedInquiries[0]).toEqual({
      billerCode: 'ELECTROCO',
      serviceCode: 'prepaid',
      customerInputs: { meterNumber: '10000001' },
    })
    expect(capturedInquiries[0]).not.toHaveProperty('amount')

    // Non-TOPUPNET biller with amountMode='open' collects numeric input + top-level amount
    await user.click(screen.getByRole('button', { name: strings.back }))
    await user.click(screen.getByRole('button', { name: strings.back }))
    await user.click(await screen.findByRole('radio', { name: /MobilePay/ }))
    await user.click(
      await screen.findByRole('radio', { name: /Flexible recharge/ }),
    )
    await user.click(screen.getByRole('button', { name: strings.continue }))

    const pinInput = await screen.findByLabelText(/Subscriber PIN/)
    expect(pinInput).toHaveAttribute('inputmode', 'numeric')
    await user.type(pinInput, 'abcd')
    await user.type(await screen.findByLabelText(/Top-up amount/), '50')
    await user.click(screen.getByRole('button', { name: strings.continue }))

    expect(
      await screen.findByText(strings.validation.numeric),
    ).toBeInTheDocument()

    await user.clear(pinInput)
    await user.type(pinInput, '1234')
    await user.click(screen.getByRole('button', { name: strings.continue }))

    expect(
      await screen.findByRole('heading', { name: strings.reviewTitle }),
    ).toBeInTheDocument()
    expect(capturedInquiries[1]).toEqual({
      billerCode: 'MOBILEPAY',
      serviceCode: 'flex_recharge',
      customerInputs: { subscriberPin: '1234' },
      amount: '50.00',
    })
  })

  it('shows balance shortfall warning on Review and handles 422 INSUFFICIENT_FUNDS with wallet link', async () => {
    const user = userEvent.setup()
    await renderPay()

    await user.click(await screen.findByRole('radio', { name: /ElectroCo/ }))
    await user.click(
      await screen.findByRole('radio', { name: /Postpaid account/ }),
    )
    await user.click(screen.getByRole('button', { name: strings.continue }))
    await user.type(await screen.findByLabelText(/Account number/), '12345678')
    await user.click(screen.getByRole('button', { name: strings.continue }))

    // Postpaid bill is 450.00 + 5.00 = 455.00 while customer wallet is 350.00
    expect(
      await screen.findByText(strings.insufficientBalanceTitle),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        strings.insufficientBalanceDescription('EGP 105.00', 'EGP 350.00'),
      ),
    ).toBeInTheDocument()

    await payAndWait(user, outcome.rejectedTitle)
    expect(screen.getByText(en.errors.insufficientFunds)).toBeInTheDocument()
    expect(screen.getByText(/PL-2026-/)).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: outcome.topUpWallet }),
    ).toHaveAttribute('href', '/wallet')
  })

  it('shows account limit warning on Review and handles pending/unavailable inquiry retry', async () => {
    const user = userEvent.setup()
    let attempt = 0

    server.use(
      http.post('*/v1/payments/inquiries', ({ request }) => {
        attempt += 1
        if (attempt === 1) {
          return ok(request, {
            inquiryId: crypto.randomUUID(),
            billerCode: 'TOPUPNET',
            serviceCode: 'airtime',
            amountMode: 'open',
            status: 'pending' as const,
          })
        }
        return ok(request, {
          inquiryId: crypto.randomUUID(),
          billerCode: 'TOPUPNET',
          serviceCode: 'airtime',
          billerReference: 'BIL-LIMIT-1',
          amountMode: 'open',
          billAmount: '6000.00',
          serviceFee: '0.00',
          totalAmount: '6000.00',
          currency: 'EGP',
          status: 'success' as const,
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
        })
      }),
    )

    await renderPay()
    await user.click(await screen.findByRole('radio', { name: /TopUpNet/ }))
    await user.click(await screen.findByRole('radio', { name: /Mobile top-up/ }))
    await user.click(screen.getByRole('button', { name: strings.continue }))

    await user.type(await screen.findByLabelText(/Mobile number/), '01012345678')
    await user.type(await screen.findByLabelText(/Top-up amount/), '6000')
    await user.click(screen.getByRole('button', { name: strings.continue }))

    expect(
      await screen.findByText(strings.inquiryPending),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: strings.retryInquiry }))
    expect(
      await screen.findByRole('heading', { name: strings.reviewTitle }),
    ).toBeInTheDocument()
    // Basic customer single/daily limit is 5000.00
    expect(
      await screen.findByText(strings.limitExceededTitle),
    ).toBeInTheDocument()
  })

  it('handles client timeout errors and reuses the same Idempotency-Key on retry', async () => {
    const user = userEvent.setup()
    let paymentAttempt = 0
    const keys: string[] = []

    const originalFetch = globalThis.fetch
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const request = input instanceof Request ? input : new Request(input, init)
        if (
          request.method === 'POST' &&
          new URL(request.url).pathname === '/v1/payments'
        ) {
          paymentAttempt += 1
          keys.push(request.headers.get('idempotency-key') ?? '')
          if (paymentAttempt === 1) {
            throw new DOMException('The operation timed out.', 'TimeoutError')
          }
        }
        return originalFetch(input, init)
      })

    server.use(
      http.post('*/v1/payments', ({ request }) => ok(request, completedPayment())),
    )

    try {
      await renderPay()
      await reachReview(user)
      await user.click(screen.getByRole('button', { name: strings.payNow }))

      expect(
        await screen.findByRole('heading', { name: outcome.networkTitle }),
      ).toBeInTheDocument()
      expect(screen.getByText(en.errors.paymentTimeout)).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: outcome.tryAgain }))
      expect(
        await screen.findByRole('heading', { name: outcome.completedTitle }),
      ).toBeInTheDocument()
      expect(keys).toHaveLength(2)
      expect(keys[1]).toBe(keys[0])
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('handles UNKNOWN biller timeout outcome cleanly while keeping funds held', async () => {
    const user = userEvent.setup()
    await renderPay()
    await reachReview(user, '10000097')
    await payAndWait(user, outcome.unknownTitle)

    expect(screen.getByText(outcome.unknownDescription)).toBeInTheDocument()
    expect(screen.getByText(/PL-2026-/)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: outcome.tryAgain }),
    ).not.toBeInTheDocument()
    expect(
      within(screen.getByRole('main')).getByRole('link', {
        name: outcome.viewPayment,
      }),
    ).toBeInTheDocument()
  })

  it('requires customer lookup before agent pay-on-behalf, calls /v1/agent/payments with customerId & Idempotency-Key, and displays commission', async () => {
    const user = userEvent.setup()
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    await authenticateAs('agent@example.com')
    renderApp(['/pay'])

    expect(
      await screen.findByRole('heading', { name: strings.agentTitle }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(en.pages.agent.noCustomerSelectedTitle),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('radio', { name: /ElectroCo/ }),
    ).not.toBeInTheDocument()

    // Look up customer by phone number
    await user.type(
      screen.getByLabelText(en.pages.agent.identifierLabel),
      '+201012345678',
    )
    await user.click(
      screen.getByRole('button', { name: en.pages.agent.search }),
    )

    expect(await screen.findByText('Mona Hassan')).toBeInTheDocument()
    expect(screen.getByText('•••••678')).toBeInTheDocument()
    // Ensure input cleared / masked result only in customer card
    await user.click(
      screen.getByRole('button', { name: en.pages.agent.selectCustomer }),
    )

    // Complete biller + details
    await reachReview(user)

    expect(screen.queryByText('+201012345678')).not.toBeInTheDocument()
    const review = screen.getByRole('heading', { name: strings.reviewTitle })
      .closest('section')!
    expect(within(review).getByText('Mona Hassan')).toBeInTheDocument()
    expect(within(review).getByText(/\(•••••678\)/)).toBeInTheDocument()
    // Does not leak agent wallet balance (EGP 1,250.00) as customer's balance
    expect(screen.queryByText('EGP 1,250.00')).not.toBeInTheDocument()
    expect(screen.getByText(strings.agentWalletDebitNote)).toBeInTheDocument()

    await payAndWait(user, outcome.completedTitle)

    expect(screen.getByText(strings.commission)).toBeInTheDocument()
    expect(screen.getByText('EGP 2.50')).toBeInTheDocument()
    expect(screen.getByText(/\(•••••678\)/)).toBeInTheDocument()

    const requests = paymentRequests(fetchSpy)
    expect(requests).toHaveLength(1)
    expect(new URL(requests[0].url).pathname).toBe('/v1/agent/payments')
    expect(requests[0].headers.get('idempotency-key')).toBeTruthy()
    expect(db.payments[0]).toMatchObject({
      customerId: CUSTOMER_ID,
      agentId: AGENT_ID,
      commission: '2.50',
      status: 'COMPLETED',
    })

    // Customer wallet debited 185.00 (350.00 -> 165.00); Agent wallet credited commission 2.50 (1250.00 -> 1252.50)
    expect(walletFor(CUSTOMER_ID)?.availableBalance).toBe('165.00')
    expect(walletFor(AGENT_ID)?.availableBalance).toBe('1252.50')
  })

  it('rejects agent pay-on-behalf when customer account is blocked without charging', async () => {
    const user = userEvent.setup()
    const customerAccount = db.accounts.find(
      (entry) => entry.user.id === CUSTOMER_ID,
    )
    if (customerAccount) {
      customerAccount.user.status = 'blocked'
    }

    await authenticateAs('agent@example.com')
    renderApp(['/pay'])

    await user.type(
      await screen.findByLabelText(en.pages.agent.identifierLabel),
      'CUST-1001',
    )
    await user.click(
      screen.getByRole('button', { name: en.pages.agent.search }),
    )
    expect(
      await screen.findByText(en.pages.agent.blockedWarningTitle),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: en.pages.agent.selectCustomer }),
    )
    await reachReview(user)
    await payAndWait(user, outcome.rejectedTitle)

    expect(screen.getByText(en.errors.paymentBlocked)).toBeInTheDocument()
    expect(walletFor(CUSTOMER_ID)?.availableBalance).toBe('350.00')
    expect(walletFor(AGENT_ID)?.availableBalance).toBe('1250.00')
  })
})
