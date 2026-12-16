import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'
import { en } from '../i18n/en'
import { ok, pageOf } from '../mocks/http'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'
import { server } from '../test/server'

const strings = en.pages.refunds
const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111'

const SAMPLE_REFUNDS = [
  {
    id: 'rf-1',
    paymentReference: 'PL-2026-00000042',
    customerId: CUSTOMER_ID,
    reason: 'Duplicate bill charge on prepaid meter',
    amount: '215.00',
    status: 'pending' as const,
    reviewNotes: null,
    reviewedAt: null,
    createdAt: '2026-01-08T10:00:00.000Z',
  },
  {
    id: 'rf-2',
    paymentReference: 'PL-2026-00000040',
    customerId: CUSTOMER_ID,
    reason: 'Service interrupted before activation',
    amount: '120.00',
    status: 'approved' as const,
    reviewNotes: 'Confirmed with biller settlement team.',
    reviewedAt: '2026-01-07T14:30:00.000Z',
    createdAt: '2026-01-07T09:15:00.000Z',
  },
  {
    id: 'rf-3',
    paymentReference: 'PL-2026-00000039',
    customerId: CUSTOMER_ID,
    reason: 'Requested refund after meter token was already redeemed',
    amount: '95.00',
    status: 'rejected' as const,
    reviewNotes: 'Electricity token was already delivered and applied.',
    reviewedAt: '2026-01-06T16:00:00.000Z',
    createdAt: '2026-01-06T11:00:00.000Z',
  },
]

describe('RefundsPage', () => {
  it('renders pending, approved, and rejected refund requests with review details', async () => {
    server.use(
      http.get('*/v1/refund-requests', ({ request }) =>
        ok(request, pageOf(request, SAMPLE_REFUNDS)),
      ),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/refunds'])

    const table = await screen.findByRole('table', { name: strings.tableLabel })
    expect(within(table).getByText('PL-2026-00000042')).toHaveAttribute(
      'href',
      '/payments/PL-2026-00000042',
    )
    expect(
      within(table).getByText('Duplicate bill charge on prepaid meter'),
    ).toBeInTheDocument()
    expect(within(table).getByText('EGP 215.00')).toBeInTheDocument()
    expect(within(table).getByText(strings.status.pending)).toBeInTheDocument()
    expect(within(table).getByText(strings.status.approved)).toBeInTheDocument()
    expect(within(table).getByText(strings.status.rejected)).toBeInTheDocument()
    expect(
      within(table).getByText(
        `${strings.reviewNotesLabel}: Electricity token was already delivered and applied.`,
      ),
    ).toBeInTheDocument()
  })

  it('filters refund requests by status and resets from a filtered empty state', async () => {
    const user = userEvent.setup()
    const requestedStatuses: string[] = []

    server.use(
      http.get('*/v1/refund-requests', ({ request }) => {
        const status = new URL(request.url).searchParams.get('status') ?? 'all'
        requestedStatuses.push(status)
        const matching =
          status === 'all'
            ? SAMPLE_REFUNDS.slice(0, 2)
            : SAMPLE_REFUNDS.slice(0, 2).filter((row) => row.status === status)
        return ok(request, pageOf(request, matching))
      }),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/refunds'])

    await screen.findByText('Duplicate bill charge on prepaid meter')

    await user.selectOptions(
      screen.getByLabelText(strings.statusFilterLabel),
      'approved',
    )
    expect(
      await screen.findByText('Service interrupted before activation'),
    ).toBeInTheDocument()
    expect(
      screen.queryByText('Duplicate bill charge on prepaid meter'),
    ).not.toBeInTheDocument()

    await user.selectOptions(
      screen.getByLabelText(strings.statusFilterLabel),
      'rejected',
    )
    expect(
      await screen.findByText(strings.filteredEmptyTitle),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: strings.clearFilter }))
    expect(
      await screen.findByText('Duplicate bill charge on prepaid meter'),
    ).toBeInTheDocument()
    expect(requestedStatuses).toEqual(['all', 'approved', 'rejected'])
  })

  it('paginates through refund requests using PagePagination', async () => {
    const user = userEvent.setup()
    const many = Array.from({ length: 22 }, (_, index) => ({
      id: `rf-page-${index}`,
      paymentReference: `PL-2026-${String(index + 1).padStart(8, '0')}`,
      customerId: CUSTOMER_ID,
      reason: `Refund reason number ${index + 1}`,
      amount: '50.00',
      status: 'pending' as const,
      reviewNotes: null,
      reviewedAt: null,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    }))

    server.use(
      http.get('*/v1/refund-requests', ({ request }) =>
        ok(request, pageOf(request, many)),
      ),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/refunds'])

    expect(await screen.findByText('Refund reason number 1')).toBeInTheDocument()
    expect(screen.queryByText('Refund reason number 21')).not.toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: en.components.pagination.next }),
    )

    expect(
      await screen.findByText('Refund reason number 21'),
    ).toBeInTheDocument()
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument()
  })

  it('shows an empty state when no refund requests have been submitted', async () => {
    await authenticateAs('customer@example.com')
    renderApp(['/refunds'])

    expect(await screen.findByText(strings.emptyTitle)).toBeInTheDocument()
    expect(screen.getByText(strings.emptyDescription)).toBeInTheDocument()
  })

  it('renders an error state with requestId and retries on failure', async () => {
    const user = userEvent.setup()
    let calls = 0

    server.use(
      http.get('*/v1/refund-requests', ({ request }) => {
        calls += 1
        if (calls <= 2) {
          return HttpResponse.json(
            {
              code: 'INTERNAL_ERROR',
              message: 'Service temporarily down',
              requestId: 'req-refunds-500',
            },
            { status: 500 },
          )
        }
        return ok(request, pageOf(request, SAMPLE_REFUNDS.slice(0, 1)))
      }),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/refunds'])

    expect(
      await screen.findByText(en.errors.server, {}, { timeout: 3_000 }),
    ).toBeInTheDocument()
    expect(screen.getByText(/req-refunds-500/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: en.common.retry }))
    expect(
      await screen.findByText('Duplicate bill charge on prepaid meter'),
    ).toBeInTheDocument()
    expect(calls).toBe(3)
  })
})
