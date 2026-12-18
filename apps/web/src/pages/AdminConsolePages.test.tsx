import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { en } from '../i18n/en'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'

const strings = en.pages.admin
const underDevelopment = en.common.underDevelopment

describe('Admin Console screens', () => {
  it('shows the users page as under development', async () => {
    await authenticateAs('admin@example.com')
    renderApp(['/admin/users'])

    expect(
      await screen.findByRole('heading', { name: strings.users.title }),
    ).toBeInTheDocument()
    expect(screen.getByText(underDevelopment.badge)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: strings.users.createStaff }),
    ).not.toBeInTheDocument()
  })

  it('shows the promotions page as under development', async () => {
    await authenticateAs('admin@example.com')
    renderApp(['/admin/promotions'])

    expect(
      await screen.findByRole('heading', { name: strings.promotions.title }),
    ).toBeInTheDocument()
    expect(screen.getByText(underDevelopment.badge)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: strings.promotions.createButton }),
    ).not.toBeInTheDocument()
  })

  it('shows the reconciliation page as under development', async () => {
    await authenticateAs('admin@example.com')
    renderApp(['/admin/reconciliation'])

    expect(
      await screen.findByRole('heading', {
        name: strings.reconciliation.title,
      }),
    ).toBeInTheDocument()
    expect(screen.getByText(underDevelopment.badge)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', {
        name: strings.reconciliation.runButton,
      }),
    ).not.toBeInTheDocument()
  })

  it('shows the audit log page as under development', async () => {
    await authenticateAs('admin@example.com')
    renderApp(['/admin/audit-log'])

    expect(
      await screen.findByRole('heading', { name: strings.auditLog.title }),
    ).toBeInTheDocument()
    expect(screen.getByText(underDevelopment.badge)).toBeInTheDocument()
  })

  it('displays typed settings, validates number/integer edits, and saves updates', async () => {
    const user = userEvent.setup()
    await authenticateAs('admin@example.com')
    renderApp(['/admin/settings'])

    expect(
      await screen.findByText('payments.velocity.maxAttempts'),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', {
        name: `${strings.settings.editButton} payments.velocity.maxAttempts`,
      }),
    )
    const dialog = await screen.findByRole('dialog', {
      name: strings.settings.editDialogTitle,
    })
    const valueInput = within(dialog).getByLabelText(
      strings.settings.valueLabel,
    )
    await user.clear(valueInput)
    await user.type(valueInput, '3.5')
    await user.click(
      within(dialog).getByRole('button', { name: strings.settings.saveButton }),
    )
    expect(
      within(dialog).getByText(strings.settings.invalidInteger),
    ).toBeInTheDocument()

    await user.clear(valueInput)
    await user.type(valueInput, '8')
    await user.click(
      within(dialog).getByRole('button', { name: strings.settings.saveButton }),
    )

    expect(
      await screen.findByText(
        strings.settings.updatedToast('payments.velocity.maxAttempts'),
      ),
    ).toBeInTheDocument()
    expect(await screen.findByText('8')).toBeInTheDocument()
  })

  it('blocks non-admin roles from accessing admin routes', async () => {
    await authenticateAs('support@example.com')
    renderApp(['/admin/settings'])

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: en.auth.deniedTitle,
      }),
    ).toBeInTheDocument()
  })
})
