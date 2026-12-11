import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { en } from '../../i18n/en'
import { renderApp } from '../../test/render'

const strings = en.pages.register

describe('RegisterPage', () => {
  it('rejects an empty form with field-level errors', async () => {
    const user = userEvent.setup()
    renderApp(['/register'])

    await user.click(screen.getByRole('button', { name: strings.submit }))

    expect(screen.getByText(strings.validation.name)).toBeInTheDocument()
    expect(screen.getByText(strings.validation.identifier)).toBeInTheDocument()
    expect(screen.getByText(strings.validation.phone)).toBeInTheDocument()
    expect(screen.getByText(strings.validation.email)).toBeInTheDocument()
    expect(screen.getByText(strings.validation.password)).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { level: 1, name: strings.title }),
    ).toBeInTheDocument()
  })

  it('registers a customer and opens the wallet', async () => {
    const user = userEvent.setup()
    renderApp(['/register'])

    await user.type(screen.getByLabelText(strings.name), 'Yara Ali')
    await user.type(screen.getByLabelText(strings.identifier), 'CUST-9001')
    await user.type(screen.getByLabelText(strings.phone), '+201011112222')
    await user.type(screen.getByLabelText(strings.email), 'yara@example.com')
    await user.type(screen.getByLabelText(strings.password), 'password123')
    await user.click(screen.getByRole('button', { name: strings.submit }))

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Wallet' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('navigation', { name: 'Main' }),
    ).toHaveTextContent('Pay a bill')
  })
})
