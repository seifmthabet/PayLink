import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { en } from '../../i18n/en'
import { authenticateAs } from '../../test/auth'
import { renderApp } from '../../test/render'
import { getToken } from './session'

describe('role-based navigation', () => {
  it('shows only the support item to support users', async () => {
    await authenticateAs('support@example.com')
    renderApp(['/'])

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Support' }),
    ).toBeInTheDocument()

    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(nav).toHaveTextContent('Support')
    expect(nav).not.toHaveTextContent('Wallet')
    expect(nav).not.toHaveTextContent('Admin')
  })

  it('shows only the admin item to administrators', async () => {
    await authenticateAs('admin@example.com')
    renderApp(['/'])

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Admin' }),
    ).toBeInTheDocument()

    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(nav).toHaveTextContent('Admin')
    expect(nav).not.toHaveTextContent('Support')
    expect(nav).not.toHaveTextContent('Wallet')
  })

  it('logs out from the sidebar account menu', async () => {
    const user = userEvent.setup()
    await authenticateAs('customer@example.com')
    renderApp(['/wallet'])

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Wallet' }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Mona Hassan/ }))
    await user.click(screen.getByRole('button', { name: en.auth.logout }))

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sign in' }),
    ).toBeInTheDocument()
    expect(getToken()).toBeNull()
  })
})
