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
  it('shows available and held balances with signed activity', async () => {
    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    expect(await screen.findByText('350.00')).toBeInTheDocument()
    expect(screen.getByText(strings.held)).toBeInTheDocument()
    expect(screen.getByText('0.00')).toBeInTheDocument()

    expect(
      screen.getByRole('heading', { name: strings.activityTitle }),
    ).toBeInTheDocument()
    expect(screen.getByText('+565.00 EGP')).toBeInTheDocument()
    expect(screen.getByText('-215.00 EGP')).toBeInTheDocument()
  })

  it('tops up a customer wallet and refreshes balance and activity', async () => {
    const user = userEvent.setup()
    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    await screen.findByText('350.00')
    await user.click(screen.getByRole('button', { name: strings.topUp }))
    await user.type(screen.getByLabelText(strings.amount), '100')
    await user.click(screen.getByRole('button', { name: strings.submit }))

    expect(
      await screen.findByText(strings.success),
    ).toBeInTheDocument()
    expect(await screen.findByText('450.00')).toBeInTheDocument()
    expect(await screen.findByText('+100.00 EGP')).toBeInTheDocument()
  })

  it('validates the amount before sending a request', async () => {
    const user = userEvent.setup()
    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    await screen.findByText('350.00')
    await user.click(screen.getByRole('button', { name: strings.topUp }))
    await user.type(screen.getByLabelText(strings.amount), '1.234')
    await user.click(screen.getByRole('button', { name: strings.submit }))

    expect(screen.getByText(strings.amountError)).toBeInTheDocument()
    expect(screen.queryByText(strings.success)).not.toBeInTheDocument()
  })

  it('closes the top-up with Cancel or Escape and keeps focus on the trigger', async () => {
    const user = userEvent.setup()
    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    await screen.findByText('350.00')
    const trigger = screen.getByRole('button', { name: strings.topUp })
    await user.click(trigger)

    screen.getByRole('button', { name: strings.cancel }).focus()
    await user.keyboard('{Enter}')

    expect(
      screen.queryByRole('heading', { name: strings.topUpTitle }),
    ).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()

    await user.keyboard('{Enter}')
    expect(
      await screen.findByRole('heading', { name: strings.topUpTitle }),
    ).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(
      screen.queryByRole('heading', { name: strings.topUpTitle }),
    ).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('offers only the card method to a customer', async () => {    const user = userEvent.setup()
    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    await screen.findByText('350.00')
    await user.click(screen.getByRole('button', { name: strings.topUp }))

    expect(
      screen.getByRole('radio', { name: /^Card/ }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('radio', { name: /Agent cash/ }),
    ).not.toBeInTheDocument()
  })

  it('records an agent cash top-up for a customer id', async () => {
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

    await screen.findByText('1,250.00')
    await user.click(screen.getByRole('button', { name: strings.topUp }))
    await user.type(screen.getByLabelText(strings.amount), '50')
    await user.click(screen.getByRole('radio', { name: /Agent cash/ }))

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

  it('reuses the idempotency key when a failed top-up is retried', async () => {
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
              code: 'TOPUP_PROVIDER_NOT_CONFIGURED',
              message: 'No provider.',
            },
            { status: 422 },
          )
        }
        return HttpResponse.json(
          {
            id: crypto.randomUUID(),
            reference: 'TU-2026-000010',
            amount: '10.00',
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

    await screen.findByText('350.00')
    await user.click(screen.getByRole('button', { name: strings.topUp }))
    await user.type(screen.getByLabelText(strings.amount), '10')
    await user.click(screen.getByRole('button', { name: strings.submit }))

    expect(
      await screen.findByText(en.errors.topUpProvider),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: strings.submit }))

    expect(await screen.findByText(strings.success)).toBeInTheDocument()
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(keys[1])
    expect(keys[0]).not.toBe('')
  })

  it('disables the form while the top-up is in flight', async () => {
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

    await screen.findByText('350.00')
    await user.click(screen.getByRole('button', { name: strings.topUp }))
    await user.type(screen.getByLabelText(strings.amount), '25')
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
})
