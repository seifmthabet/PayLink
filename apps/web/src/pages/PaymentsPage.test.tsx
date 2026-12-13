import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'
import type { Payment } from '../api/types'
import { en } from '../i18n/en'
import { ok } from '../mocks/http'
import { server } from '../test/server'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'

const strings = en.pages.payments
const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111'

function payment(
  reference: string,
  overrides: Partial<Payment> = {},
): Payment {
  return {
    id: crypto.randomUUID(),
    reference,
    customerId: CUSTOMER_ID,
    billerCode: 'ELECTROCO',
    serviceCode: 'prepaid',
    amount: '180.00',
    fee: '5.00',
    total: '185.00',
    currency: 'EGP',
    status: 'COMPLETED',
    createdAt: '2026-02-10T09:30:00.000Z',
    updatedAt: '2026-02-10T09:30:00.000Z',
    ...overrides,
  }
}

describe('PaymentsPage', () => {
  it('lists biller, service, amount, status and date', async () => {
    await authenticateAs('customer@example.com')
    renderApp(['/payments'])

    expect(
      (await screen.findAllByText('ElectroCo · Prepaid')).length,
    ).toBeGreaterThan(0)
    expect(screen.getByText('215.00 EGP')).toBeInTheDocument()
    expect(screen.getByText('Paid')).toBeInTheDocument()
    expect(screen.getByText('5 Jan 2026')).toBeInTheDocument()

    expect(screen.getByText('305.00 EGP')).toBeInTheDocument()
    expect(screen.getByText('Processing')).toBeInTheDocument()

    expect(
      screen.getByRole('link', { name: /PL-2026-00000042/ }),
    ).toHaveAttribute('href', '/payments/PL-2026-00000042')
  })

  it('loads the next page when Load more is pressed', async () => {
    const user = userEvent.setup()

    server.use(
      http.get('*/v1/payments', ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get('page') ?? '1')
        const data =
          page === 1
            ? [payment('PL-2026-00000101'), payment('PL-2026-00000102')]
            : [payment('PL-2026-00000103')]

        return ok(request, {
          data,
          pagination: {
            page,
            limit: 20,
            totalItems: 3,
            totalPages: 2,
          },
        })
      }),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/payments'])

    expect(await screen.findByText('PL-2026-00000101')).toBeInTheDocument()
    expect(screen.queryByText('PL-2026-00000103')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: strings.loadMore }))

    expect(
      await screen.findByText('PL-2026-00000103'),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: strings.loadMore }),
    ).not.toBeInTheDocument()
  })

  it('shows an empty state when there are no payments', async () => {
    server.use(
      http.get('*/v1/payments', ({ request }) =>
        ok(request, {
          data: [],
          pagination: { page: 1, limit: 20, totalItems: 0, totalPages: 0 },
        }),
      ),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/payments'])

    expect(
      await screen.findByText(strings.emptyTitle),
    ).toBeInTheDocument()
  })

  it('shows an error state that retries', async () => {
    server.use(
      http.get('*/v1/payments', () =>
        HttpResponse.json(
          { code: 'INTERNAL_ERROR', message: 'Boom.' },
          { status: 500 },
        ),
      ),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/payments'])

    expect(
      await screen.findByText(strings.errorTitle, {}, { timeout: 4_000 }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: en.common.retry }),
    ).toBeInTheDocument()
  })
})
