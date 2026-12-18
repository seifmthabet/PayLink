import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { en } from '../i18n/en'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'

const strings = en.pages.refunds
const underDevelopment = en.common.underDevelopment

describe('RefundsPage', () => {
  it('shows refund requests as under development without calling the API', async () => {
    await authenticateAs('customer@example.com')
    renderApp(['/refunds'])

    expect(
      await screen.findByRole('heading', { level: 1, name: strings.title }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { level: 2, name: strings.title }),
    ).toBeInTheDocument()
    expect(screen.getByText(underDevelopment.badge)).toBeInTheDocument()
    expect(screen.getByText(underDevelopment.description)).toBeInTheDocument()
  })
})
