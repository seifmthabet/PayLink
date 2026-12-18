import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { en } from '../i18n/en'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'

const strings = en.pages.support
const underDevelopment = en.common.underDevelopment

describe('Support console screens', () => {
  it('shows the support users page as under development', async () => {
    await authenticateAs('support@example.com')
    renderApp(['/support/users'])

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: strings.users.title,
      }),
    ).toBeInTheDocument()
    expect(screen.getByText(underDevelopment.badge)).toBeInTheDocument()
    expect(
      screen.queryByLabelText(strings.users.queryLabel),
    ).not.toBeInTheDocument()
  })

  it('shows the support payments page as under development', async () => {
    await authenticateAs('support@example.com')
    renderApp(['/support/payments'])

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: strings.payments.title,
      }),
    ).toBeInTheDocument()
    expect(screen.getByText(underDevelopment.badge)).toBeInTheDocument()
  })

  it('shows the support refunds page as under development', async () => {
    await authenticateAs('support@example.com')
    renderApp(['/support/refunds'])

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: strings.refunds.title,
      }),
    ).toBeInTheDocument()
    expect(screen.getByText(underDevelopment.badge)).toBeInTheDocument()
  })

  describe('SupportReconciliationPage (/support/reconciliation)', () => {
    it('lists discrepancies, filters by status, and confirms reviewed and resolved transitions with notes', async () => {
      const user = userEvent.setup()
      await authenticateAs('support@example.com')
      renderApp(['/support/reconciliation'])

      const table = await screen.findByRole('table', {
        name: strings.reconciliation.tableLabel,
      })
      expect(
        within(table).getByText(
          strings.reconciliation.differenceType.amount_mismatch,
        ),
      ).toBeInTheDocument()

      // Mark first item as reviewed
      const unreviewedRow = within(table)
        .getByText('PL-2026-00000042')
        .closest('tr')!
      await user.click(
        within(unreviewedRow).getByRole('button', {
          name: strings.reconciliation.markReviewed,
        }),
      )
      const reviewDialog = await screen.findByRole('dialog', {
        name: strings.reconciliation.reviewDialogTitle,
      })
      await user.type(
        within(reviewDialog).getByLabelText(strings.reconciliation.notesLabel),
        'Verified fee delta with ElectroCo report',
      )
      await user.click(
        within(reviewDialog).getByRole('button', {
          name: strings.reconciliation.confirmReviewed,
        }),
      )

      expect(
        await screen.findByText(
          strings.reconciliation.updatedToast(
            'PL-2026-00000042',
            strings.reconciliation.status.reviewed,
          ),
        ),
      ).toBeInTheDocument()

      // Resolve it next
      const updatedRow = within(table)
        .getByText('PL-2026-00000042')
        .closest('tr')!
      await user.click(
        within(updatedRow).getByRole('button', {
          name: strings.reconciliation.markResolved,
        }),
      )
      const resolveDialog = await screen.findByRole('dialog', {
        name: strings.reconciliation.resolveDialogTitle,
      })
      await user.click(
        within(resolveDialog).getByRole('button', {
          name: strings.reconciliation.confirmResolved,
        }),
      )

      expect(
        await screen.findByText(
          strings.reconciliation.updatedToast(
            'PL-2026-00000042',
            strings.reconciliation.status.resolved,
          ),
        ),
      ).toBeInTheDocument()

      // Filter resolved
      await user.selectOptions(
        screen.getByLabelText(strings.reconciliation.statusLabel),
        'resolved',
      )
      expect(
        await screen.findByText('PL-2026-00000042'),
      ).toBeInTheDocument()
      expect(screen.queryByText('PL-2026-00000043')).not.toBeInTheDocument()
    })

    it('denies non-support users from opening support queues', async () => {
      await authenticateAs('admin@example.com')
      renderApp(['/support/reconciliation'])

      expect(
        await screen.findByRole('heading', {
          level: 1,
          name: en.auth.deniedTitle,
        }),
      ).toBeInTheDocument()
    })
  })
})
