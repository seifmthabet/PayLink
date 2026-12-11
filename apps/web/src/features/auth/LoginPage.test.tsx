import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { en } from '../../i18n/en'
import { renderApp } from '../../test/render'

describe('LoginPage', () => {
  it('signs a customer in and opens the role home', async () => {
    const user = userEvent.setup()
    renderApp(['/login'])

    await user.type(
      screen.getByLabelText(en.pages.login.identifier),
      'customer@example.com',
    )
    await user.type(
      screen.getByLabelText(en.pages.login.password),
      'password123',
    )
    await user.click(screen.getByRole('button', { name: en.pages.login.submit }))

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Wallet' }),
    ).toBeInTheDocument()

    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(nav).toHaveTextContent('Pay a bill')
    expect(nav).toHaveTextContent('Payments')
    expect(nav).not.toHaveTextContent('Support')
    expect(nav).not.toHaveTextContent('Admin')
  })

  it('shows a friendly message when the credentials are wrong', async () => {
    const user = userEvent.setup()
    renderApp(['/login'])

    await user.type(
      screen.getByLabelText(en.pages.login.identifier),
      'customer@example.com',
    )
    await user.type(
      screen.getByLabelText(en.pages.login.password),
      'wrong-password',
    )
    await user.click(screen.getByRole('button', { name: en.pages.login.submit }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      en.errors.invalidCredentials,
    )
    expect(
      screen.getByRole('heading', { level: 1, name: 'Sign in' }),
    ).toBeInTheDocument()
  })
})
