import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { en } from '../i18n/en'
import { db } from '../mocks/db'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'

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
    expect(await screen.findByText('215.00 EGP')).toBeInTheDocument()
    expect(screen.getByText('210.00 EGP')).toBeInTheDocument()
    expect(screen.getByText('5.00 EGP')).toBeInTheDocument()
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

    expect(await screen.findByText('305.00 EGP')).toBeInTheDocument()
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
})
