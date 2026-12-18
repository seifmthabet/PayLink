import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { en } from '../i18n/en'
import { db } from '../mocks/db'
import { ok } from '../mocks/http'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'
import { server } from '../test/server'

const strings = en.pages.paymentDetail

describe('PaymentDetailPage', () => {
  it('shows the receipt, status and timeline for a completed payment', async () => {
    const user = userEvent.setup()
    db.paymentBillerReferences.set('PL-2026-00000042', 'BIL-000042')
    await authenticateAs('customer@example.com')
    renderApp(['/payments/PL-2026-00000042'])

    expect(
      await screen.findByRole('heading', {
        name: /Payment PL-2026-00000042/,
      }),
    ).toBeInTheDocument()
    expect(await screen.findByText('EGP 215.00')).toBeInTheDocument()
    expect(screen.getByText('EGP 210.00')).toBeInTheDocument()
    expect(screen.getByText('EGP 5.00')).toBeInTheDocument()
    expect(screen.getByText(strings.biller)).toBeInTheDocument()
    expect(screen.getByText('ElectroCo')).toBeInTheDocument()
    expect(screen.getByText('Prepaid meter')).toBeInTheDocument()
    expect(screen.getByText('BIL-000042')).toBeInTheDocument()
    expect(
      screen.getByText(strings.status.completed.explanation),
    ).toBeInTheDocument()

    expect(screen.getByText(strings.historyTitle)).toBeInTheDocument()
    expect(
      screen.getByText(en.pages.paymentDetail.events.created),
    ).toBeInTheDocument()
    expect(
      screen.getByText(en.pages.paymentDetail.events.confirmed),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: strings.copyReference }),
    )
    expect(
      screen.getByRole('button', { name: strings.copied }),
    ).toBeInTheDocument()
  })

  it('shows a not-found state for an unknown reference', async () => {
    await authenticateAs('customer@example.com')
    renderApp(['/payments/PL-2026-NOPE'])

    expect(
      await screen.findByText(strings.notFoundTitle),
    ).toBeInTheDocument()
    expect(screen.getByText(strings.notFoundDescription)).toBeInTheDocument()
  })

  it('updates to Paid live and refreshes the wallet', async () => {
    const reference = 'PL-2026-00000043'
    await authenticateAs('customer@example.com')
    const { queryClient } = renderApp([`/payments/${reference}`])

    expect(await screen.findByText('EGP 305.00')).toBeInTheDocument()
    expect(
      screen.getByText(strings.status.sentToBiller.explanation),
    ).toBeInTheDocument()

    // Wait for the first check so the test changes the status between polls
    // rather than before the first one.
    await screen.findByText(/^Last checked /)

    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')

    const target = db.payments.find(
      (payment) => payment.reference === reference,
    )
    expect(target).toBeDefined()
    if (target) {
      target.status = 'COMPLETED'
      target.updatedAt = new Date().toISOString()
    }

    expect(
      await screen.findByText(
        strings.status.completed.explanation,
        {},
        { timeout: 4_000 },
      ),
    ).toBeInTheDocument()

    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: ['wallet'] }),
      )
    })
    expect(invalidate).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: ['payments', 'list'] }),
    )
    expect(screen.getAllByText(strings.status.completed.label).length).toBeGreaterThan(
      0,
    )
  })

  it('renders owner fields and excludes support-only internal ledger/outbox data', async () => {
    server.use(
      http.get('*/v1/payments/:reference', ({ request, params }) =>
        ok(request, {
          id: '11111111-1111-4111-8111-111111111111',
          reference: String(params.reference),
          status: 'COMPLETED',
          initiatedBy: 'agent',
          amount: '200.00',
          fee: '5.00',
          commission: '2.50',
          total: '205.00',
          currency: 'EGP',
          billAccountRef: 'ACC-9988',
          billerReference: 'BIL-7766',
          biller: {
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            code: 'ELECTROCO',
            name: 'ElectroCo',
            isActive: true,
          },
          service: null,
          createdAt: '2026-01-05T10:00:00.000Z',
          updatedAt: '2026-01-05T10:01:00.000Z',
          history: [],
          notifications: [],
          // Even if extra internal fields were returned, the owner view ignores them:
          customerId: '99999999-9999-4999-8999-999999999999',
          agentWalletId: '88888888-8888-4888-8888-888888888888',
          ledgerEntries: [
            {
              id: 'ledger-1',
              entryType: 'PAYMENT_DEBIT',
              amount: '205.00',
              direction: 'debit',
            },
          ],
          eventPublications: [
            {
              id: 'evt-1',
              eventType: 'payment.completed',
              status: 'published',
            },
          ],
        }),
      ),
    )

    await authenticateAs('agent@example.com')
    renderApp(['/payments/PL-2026-00000099'])

    expect(await screen.findByText('ACC-9988')).toBeInTheDocument()
    expect(screen.getByText('EGP 2.50')).toBeInTheDocument()
    expect(screen.getAllByText(strings.initiator.agent).length).toBeGreaterThan(
      0,
    )
    expect(screen.queryByText('PAYMENT_DEBIT')).not.toBeInTheDocument()
    expect(screen.queryByText('payment.completed')).not.toBeInTheDocument()
    expect(
      screen.queryByText('88888888-8888-4888-8888-888888888888'),
    ).not.toBeInTheDocument()
  })

  it('supports manual status refresh and displays last updated timestamp for non-final payments', async () => {
    const user = userEvent.setup()
    let resolved = false

    server.use(
      http.get('*/v1/payments/:reference', ({ request, params }) => {
        return ok(request, {
          id: '22222222-2222-4222-8222-222222222222',
          reference: String(params.reference),
          status: resolved ? 'COMPLETED' : 'UNKNOWN',
          initiatedBy: 'customer',
          amount: '100.00',
          fee: '5.00',
          total: '105.00',
          currency: 'EGP',
          createdAt: '2026-01-05T10:00:00.000Z',
          updatedAt: resolved
            ? '2026-01-05T10:05:00.000Z'
            : '2026-01-05T10:00:00.000Z',
          history: [],
          notifications: [],
        })
      }),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/payments/PL-2026-00000077'])

    const checkBtn = await screen.findByRole('button', {
      name: strings.checkStatus,
    })
    expect(
      screen.getByText(strings.status.unknown.explanation),
    ).toBeInTheDocument()

    resolved = true
    await user.click(checkBtn)

    expect(
      await screen.findByText(strings.status.completed.explanation),
    ).toBeInTheDocument()
    expect(screen.getByText(strings.updated)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: strings.checkStatus }),
    ).not.toBeInTheDocument()
  })

  it('shows refund request as under development for a completed customer payment without calling refund APIs', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await authenticateAs('customer@example.com')
    renderApp(['/payments/PL-2026-00000042'])

    expect(
      await screen.findByText(strings.refund.underDevelopment),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: strings.refund.action }),
    ).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    const refundCalls = fetchSpy.mock.calls
      .map(([input]) => input)
      .filter((input): input is Request => input instanceof Request)
      .filter((request) => new URL(request.url).pathname.includes('refund'))
    expect(refundCalls).toHaveLength(0)
  })

  it('hides the refund notice for non-completed payments and for agent users', async () => {
    await authenticateAs('customer@example.com')
    const { unmount } = renderApp(['/payments/PL-2026-00000043'])

    await screen.findByRole('heading', { name: /Payment PL-2026-00000043/ })
    expect(
      screen.queryByText(strings.refund.underDevelopment),
    ).not.toBeInTheDocument()
    unmount()

    await authenticateAs('agent@example.com')
    const agentCompleted = db.payments.find(
      (entry) => entry.reference === 'PL-2026-00000042',
    )
    if (agentCompleted) {
      agentCompleted.agentId = '22222222-2222-4222-8222-222222222222'
    }
    renderApp(['/payments/PL-2026-00000042'])

    await screen.findByRole('heading', { name: /Payment PL-2026-00000042/ })
    expect(await screen.findByText('EGP 215.00')).toBeInTheDocument()
    expect(
      screen.queryByText(strings.refund.underDevelopment),
    ).not.toBeInTheDocument()
  })
})
