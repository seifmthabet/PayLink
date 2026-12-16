import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'
import { en } from '../../i18n/en'
import { ok, pageOf } from '../../mocks/http'
import { server } from '../../test/server'
import { authenticateAs } from '../../test/auth'
import { renderApp } from '../../test/render'

const strings = en.pages.wallet
const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111'

describe('WalletPage', () => {
  it('shows available, held, and total balances with signed activity', async () => {
    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    expect(await screen.findAllByText('EGP 350.00')).toHaveLength(2)
    expect(screen.getByText(strings.available)).toBeInTheDocument()
    expect(screen.getByText(strings.held)).toBeInTheDocument()
    expect(screen.getByText(strings.total)).toBeInTheDocument()
    expect(screen.getByText('EGP 0.00')).toBeInTheDocument()

    expect(
      screen.getByRole('heading', { name: strings.activityTitle }),
    ).toBeInTheDocument()
    expect(screen.getByText('+EGP 565.00')).toBeInTheDocument()
    expect(screen.getByText('-EGP 215.00')).toBeInTheDocument()
  })

  it('allows a customer to select simulated card or agent cash instructions and complete a card top-up', async () => {
    const user = userEvent.setup()
    let submittedBody: Record<string, unknown> | null = null
    let idempotencyHeader: string | null = null

    server.use(
      http.post('*/v1/wallet/top-ups', async ({ request }) => {
        idempotencyHeader = request.headers.get('idempotency-key')
        submittedBody = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(
          {
            id: crypto.randomUUID(),
            reference: 'TU-2026-000101',
            amount: submittedBody.amount,
            method: submittedBody.method,
            status: 'completed',
            createdAt: new Date().toISOString(),
          },
          { status: 201 },
        )
      }),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    await screen.findAllByText('EGP 350.00')
    await user.click(screen.getByRole('button', { name: strings.topUp }))

    expect(
      await screen.findByRole('heading', { name: strings.customerTopUpTitle }),
    ).toBeInTheDocument()

    const cardRadio = screen.getByRole('radio', { name: /Simulated card/i })
    const agentCashRadio = screen.getByRole('radio', { name: /Agent cash/i })
    expect(cardRadio).toBeChecked()
    expect(agentCashRadio).not.toBeChecked()

    await user.click(agentCashRadio)
    expect(screen.getByText(CUSTOMER_ID)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: strings.cardSubmit }),
    ).not.toBeInTheDocument()

    await user.click(cardRadio)
    await user.type(screen.getByLabelText(strings.amount), '125')
    await user.type(screen.getByLabelText(strings.cardToken), 'tok_sim_4242')
    await user.click(screen.getByRole('button', { name: strings.cardSubmit }))

    expect(await screen.findByText(strings.success)).toBeInTheDocument()
    expect(screen.getByText(/Card · TU-2026-000101 · EGP 125\.00/)).toBeInTheDocument()
    expect(idempotencyHeader).toBeTruthy()
    expect(submittedBody).toEqual({
      amount: '125.00',
      method: 'card',
      cardToken: 'tok_sim_4242',
    })
  })

  it('validates card top-up amount and updates the wallet balance via the simulated handler', async () => {
    const user = userEvent.setup()
    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    await screen.findAllByText('EGP 350.00')
    await user.click(screen.getByRole('button', { name: strings.topUp }))

    await user.type(screen.getByLabelText(strings.amount), '0')
    await user.click(screen.getByRole('button', { name: strings.cardSubmit }))
    expect(screen.getByText(strings.amountError)).toBeInTheDocument()

    await user.clear(screen.getByLabelText(strings.amount))
    await user.type(screen.getByLabelText(strings.amount), '150')
    await user.click(screen.getByRole('button', { name: strings.cardSubmit }))

    expect(await screen.findByText(strings.success)).toBeInTheDocument()
    expect(await screen.findAllByText('EGP 500.00')).toHaveLength(2)
  })

  it('reuses the idempotency key when a failed customer card top-up is retried', async () => {
    const user = userEvent.setup()
    const keys: string[] = []
    let attempts = 0

    server.use(
      http.post('*/v1/wallet/top-ups', ({ request }) => {
        keys.push(request.headers.get('idempotency-key') ?? '')
        attempts += 1
        if (attempts === 1) {
          return HttpResponse.json(
            {
              code: 'SERVER_ERROR',
              message: 'Temporary error.',
            },
            { status: 500 },
          )
        }
        return HttpResponse.json(
          {
            id: crypto.randomUUID(),
            reference: 'TU-2026-000102',
            amount: '75.00',
            method: 'card',
            status: 'completed',
            createdAt: new Date().toISOString(),
          },
          { status: 201 },
        )
      }),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    await screen.findAllByText('EGP 350.00')
    await user.click(screen.getByRole('button', { name: strings.topUp }))
    await user.type(screen.getByLabelText(strings.amount), '75')
    await user.click(screen.getByRole('button', { name: strings.cardSubmit }))

    expect(await screen.findByText(en.errors.server)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: strings.cardSubmit }))

    expect(await screen.findByText(strings.success)).toBeInTheDocument()
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(keys[1])
    expect(keys[0]).not.toBe('')
  })

  it('closes the customer top-up panel with Close or Escape and restores focus', async () => {
    const user = userEvent.setup()
    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    await screen.findAllByText('EGP 350.00')
    const trigger = screen.getByRole('button', { name: strings.topUp })
    await user.click(trigger)

    screen.getByRole('button', { name: strings.close }).focus()
    await user.keyboard('{Enter}')

    expect(
      screen.queryByRole('heading', { name: strings.customerTopUpTitle }),
    ).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()

    await user.keyboard('{Enter}')
    expect(
      await screen.findByRole('heading', { name: strings.customerTopUpTitle }),
    ).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(
      screen.queryByRole('heading', { name: strings.customerTopUpTitle }),
    ).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('records an agent cash top-up for a customer id and refreshes balances', async () => {
    const user = userEvent.setup()
    let body: Record<string, unknown> | null = null
    server.use(
      http.post('*/v1/wallet/top-ups', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(
          {
            id: crypto.randomUUID(),
            reference: 'TU-2026-000009',
            amount: body.amount,
            method: body.method,
            status: 'completed',
            createdAt: new Date().toISOString(),
          },
          { status: 201 },
        )
      }),
    )

    await authenticateAs('agent@example.com')
    renderApp(['/wallet'])

    await screen.findAllByText('EGP 1,250.00')
    await user.click(screen.getByRole('button', { name: strings.topUp }))
    expect(
      screen.queryByRole('radio', { name: /Card/i }),
    ).not.toBeInTheDocument()

    await user.type(screen.getByLabelText(strings.amount), '50')
    await user.click(screen.getByRole('button', { name: strings.submit }))
    expect(screen.getByText(strings.customerIdError)).toBeInTheDocument()

    await user.type(screen.getByLabelText(strings.customerId), CUSTOMER_ID)
    await user.click(screen.getByRole('button', { name: strings.submit }))

    expect(await screen.findByText(strings.success)).toBeInTheDocument()
    expect(body).toMatchObject({
      amount: '50.00',
      method: 'agent_cash',
      customerId: CUSTOMER_ID,
    })
  })

  it('validates the amount before sending a request', async () => {
    const user = userEvent.setup()
    await authenticateAs('agent@example.com')
    renderApp(['/wallet'])

    await screen.findAllByText('EGP 1,250.00')
    await user.click(screen.getByRole('button', { name: strings.topUp }))
    await user.type(screen.getByLabelText(strings.amount), '1.234')
    await user.type(screen.getByLabelText(strings.customerId), CUSTOMER_ID)
    await user.click(screen.getByRole('button', { name: strings.submit }))

    expect(screen.getByText(strings.amountError)).toBeInTheDocument()
    expect(screen.queryByText(strings.success)).not.toBeInTheDocument()
  })

  it('reuses the idempotency key when a failed agent top-up is retried', async () => {
    const user = userEvent.setup()
    const keys: string[] = []
    let attempts = 0

    server.use(
      http.post('*/v1/wallet/top-ups', ({ request }) => {
        keys.push(request.headers.get('idempotency-key') ?? '')
        attempts += 1
        if (attempts === 1) {
          return HttpResponse.json(
            {
              code: 'WALLET_NOT_FOUND',
              message: 'No wallet.',
            },
            { status: 404 },
          )
        }
        return HttpResponse.json(
          {
            id: crypto.randomUUID(),
            reference: 'TU-2026-000010',
            amount: '10.00',
            method: 'agent_cash',
            status: 'completed',
            createdAt: new Date().toISOString(),
          },
          { status: 201 },
        )
      }),
    )

    await authenticateAs('agent@example.com')
    renderApp(['/wallet'])

    await screen.findAllByText('EGP 1,250.00')
    await user.click(screen.getByRole('button', { name: strings.topUp }))
    await user.type(screen.getByLabelText(strings.amount), '10')
    await user.type(screen.getByLabelText(strings.customerId), CUSTOMER_ID)
    await user.click(screen.getByRole('button', { name: strings.submit }))

    expect(
      await screen.findByText(en.errors.topUpWalletNotFound),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: strings.submit }))

    expect(await screen.findByText(strings.success)).toBeInTheDocument()
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(keys[1])
    expect(keys[0]).not.toBe('')
  })

  it('disables the agent top-up form while in flight', async () => {
    const user = userEvent.setup()
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })

    server.use(
      http.post('*/v1/wallet/top-ups', async () => {
        await gate
        return HttpResponse.json(
          {
            id: crypto.randomUUID(),
            reference: 'TU-2026-000011',
            amount: '25.00',
            method: 'agent_cash',
            status: 'completed',
            createdAt: new Date().toISOString(),
          },
          { status: 201 },
        )
      }),
    )

    await authenticateAs('agent@example.com')
    renderApp(['/wallet'])

    await screen.findAllByText('EGP 1,250.00')
    await user.click(screen.getByRole('button', { name: strings.topUp }))
    await user.type(screen.getByLabelText(strings.amount), '25')
    await user.type(screen.getByLabelText(strings.customerId), CUSTOMER_ID)
    await user.click(screen.getByRole('button', { name: strings.submit }))

    const submit = screen.getByRole('button', { name: strings.submitting })
    expect(submit).toBeDisabled()
    expect(screen.getByLabelText(strings.amount)).toBeDisabled()

    release()

    expect(await screen.findByText(strings.success)).toBeInTheDocument()
  })

  it('shows an empty state when the wallet has no activity', async () => {
    server.use(
      http.get('*/v1/wallet/transactions', ({ request }) =>
        ok(request, {
          data: [],
          pagination: { page: 1, limit: 20, totalItems: 0, totalPages: 0 },
        }),
      ),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    expect(await screen.findByText(strings.emptyTitle)).toBeInTheDocument()
  })

  it('recovers from a failed transaction load with retry', async () => {
    const user = userEvent.setup()
    let calls = 0

    server.use(
      http.get('*/v1/wallet/transactions', ({ request }) => {
        calls += 1
        if (calls === 1) {
          return HttpResponse.json(
            { code: 'NOT_FOUND', message: 'Missing.' },
            { status: 404 },
          )
        }
        return ok(request, {
          data: [],
          pagination: { page: 1, limit: 20, totalItems: 0, totalPages: 0 },
        })
      }),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    expect(
      await screen.findByText(en.errors.notFound),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: en.common.retry }))

    expect(await screen.findByText(strings.emptyTitle)).toBeInTheDocument()
    expect(calls).toBe(2)
  })

  it('loads the next page of transactions', async () => {
    const user = userEvent.setup()
    const entries = Array.from({ length: 21 }, (_, index) => ({
      id: `entry-${index}`,
      type: 'top_up' as const,
      amount: '10.00',
      status: 'completed',
      reference: `TU-${index}`,
      description: `Top-up ${index}`,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    }))

    server.use(
      http.get('*/v1/wallet/transactions', ({ request }) =>
        ok(request, pageOf(request, entries)),
      ),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    expect(await screen.findByText('Top-up 0')).toBeInTheDocument()
    expect(screen.queryByText('Top-up 20')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: strings.loadMore }))

    expect(await screen.findByText('Top-up 20')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: strings.loadMore }),
    ).not.toBeInTheDocument()
  })

  it('tags pending and failed transactions', async () => {
    server.use(
      http.get('*/v1/wallet/transactions', ({ request }) =>
        ok(request, {
          data: [
            {
              id: 'pending-1',
              type: 'payment',
              amount: '40.00',
              status: 'pending',
              reference: 'PL-1',
              description: 'Pending payment',
              createdAt: '2026-01-09T09:00:00.000Z',
            },
            {
              id: 'failed-1',
              type: 'payment',
              amount: '60.00',
              status: 'failed',
              reference: 'PL-2',
              description: 'Failed payment',
              createdAt: '2026-01-09T08:00:00.000Z',
            },
          ],
          pagination: { page: 1, limit: 20, totalItems: 2, totalPages: 1 },
        }),
      ),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    expect(await screen.findByText('Pending')).toBeInTheDocument()
    expect(screen.getByText('Failed')).toBeInTheDocument()
  })

  it('surfaces Idempotency-Replayed notice and handles 409 key-reuse vs in-progress', async () => {
    const user = userEvent.setup()
    const keys: string[] = []
    let mode: 'in_progress' | 'reused' | 'replay' = 'in_progress'

    server.use(
      http.post('*/v1/wallet/top-ups', ({ request }) => {
        keys.push(request.headers.get('idempotency-key') ?? '')
        if (mode === 'in_progress') {
          return HttpResponse.json(
            { code: 'REQUEST_IN_PROGRESS', message: 'Still running.' },
            { status: 409 },
          )
        }
        if (mode === 'reused') {
          return HttpResponse.json(
            { code: 'IDEMPOTENCY_KEY_REUSED', message: 'Key reused.' },
            { status: 409 },
          )
        }
        return HttpResponse.json(
          {
            id: crypto.randomUUID(),
            reference: 'TU-2026-000201',
            amount: '90.00',
            method: 'card',
            status: 'completed',
            createdAt: new Date().toISOString(),
          },
          { status: 201, headers: { 'Idempotency-Replayed': 'true' } },
        )
      }),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    await screen.findAllByText('EGP 350.00')
    await user.click(screen.getByRole('button', { name: strings.topUp }))
    await user.type(screen.getByLabelText(strings.amount), '90')
    await user.click(screen.getByRole('button', { name: strings.cardSubmit }))

    expect(
      await screen.findByText(en.errors.requestInProgress),
    ).toBeInTheDocument()

    mode = 'reused'
    await user.click(screen.getByRole('button', { name: strings.cardSubmit }))
    expect(
      await screen.findByText(en.errors.idempotencyKeyReused),
    ).toBeInTheDocument()
    expect(keys[1]).toBe(keys[0])

    mode = 'replay'
    await user.click(screen.getByRole('button', { name: strings.cardSubmit }))
    expect(
      await screen.findByText(strings.replayedNotice),
    ).toBeInTheDocument()
    expect(keys[2]).not.toBe(keys[1])
  })

  it('uses direction over type, displays currency, links paymentReference, and handles card 422 rejection', async () => {
    const user = userEvent.setup()
    server.use(
      http.get('*/v1/wallet/transactions', ({ request }) =>
        ok(request, {
          data: [
            {
              id: 'adj-debit-1',
              type: 'adjustment',
              direction: 'debit',
              amount: '35.00',
              currency: 'EGP',
              status: 'completed',
              reference: 'ADJ-001',
              paymentReference: 'PL-2026-00000042',
              description: 'Manual fee adjustment',
              createdAt: '2026-01-10T09:00:00.000Z',
            },
          ],
          pagination: { page: 1, limit: 20, totalItems: 1, totalPages: 1 },
        }),
      ),
      http.post('*/v1/wallet/top-ups', () =>
        HttpResponse.json(
          {
            code: 'TOPUP_PROVIDER_NOT_CONFIGURED',
            message: 'Card top-ups are unavailable right now.',
          },
          { status: 422 },
        ),
      ),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    expect(
      await screen.findByText('Manual fee adjustment'),
    ).toBeInTheDocument()
    expect(screen.getByText('-EGP 35.00')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: /Payment PL-2026-00000042/ }),
    ).toHaveAttribute('href', '/payments/PL-2026-00000042')

    await user.click(screen.getByRole('button', { name: strings.topUp }))
    await user.type(screen.getByLabelText(strings.amount), '100')
    await user.click(screen.getByRole('button', { name: strings.cardSubmit }))

    expect(
      await screen.findByText(en.errors.topUpProviderTitle),
    ).toBeInTheDocument()
    expect(screen.getByText(en.errors.topUpProvider)).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: strings.switchToAgentCash }),
    )
    expect(screen.getByText(CUSTOMER_ID)).toBeInTheDocument()
  })

  it('connects inline customer lookup in agent cash top-up to the selected customer', async () => {
    const user = userEvent.setup()
    let submittedBody: Record<string, unknown> | null = null
    const originalFetch = globalThis.fetch

    server.use(
      http.post('*/v1/wallet/top-ups', async ({ request }) => {
        submittedBody = (await request.clone().json()) as Record<string, unknown>
        return HttpResponse.json(
          {
            id: crypto.randomUUID(),
            reference: 'TU-2026-000555',
            amount: submittedBody.amount,
            method: submittedBody.method,
            status: 'completed',
            createdAt: new Date().toISOString(),
          },
          { status: 201 },
        )
      }),
    )

    expect(originalFetch).toBeDefined()
    await authenticateAs('agent@example.com')
    renderApp(['/wallet'])

    await screen.findAllByText('EGP 1,250.00')
    await user.click(screen.getByRole('button', { name: strings.topUp }))
    await user.click(
      screen.getByRole('button', { name: en.pages.agent.lookupTitle }),
    )

    await user.type(
      screen.getByLabelText(en.pages.agent.identifierLabel),
      'CUST-1001',
    )
    await user.click(
      screen.getByRole('button', { name: en.pages.agent.search }),
    )

    expect(await screen.findByText('Mona Hassan')).toBeInTheDocument()
    expect(screen.getByText('•••••678')).toBeInTheDocument()
    expect(screen.queryByText('+201012345678')).not.toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: en.pages.agent.selectCustomer }),
    )

    expect(screen.getByLabelText(strings.customerId)).toHaveValue(CUSTOMER_ID)

    await user.type(screen.getByLabelText(strings.amount), '80')
    await user.click(screen.getByRole('button', { name: strings.submit }))

    expect(await screen.findByText(strings.success)).toBeInTheDocument()
    expect(submittedBody).toMatchObject({
      amount: '80.00',
      method: 'agent_cash',
      customerId: CUSTOMER_ID,
    })
  })
})
