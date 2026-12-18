import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { en } from '../i18n/en'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'

const strings = en.pages.agent
const underDevelopment = en.common.underDevelopment

describe('AgentCustomersPage', () => {
  it('shows customer lookup as under development without calling the API', async () => {
    await authenticateAs('agent@example.com')
    renderApp(['/customers'])

    expect(
      await screen.findByRole('heading', { name: strings.customersTitle }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: strings.lookupTitle }),
    ).toBeInTheDocument()
    expect(screen.getByText(underDevelopment.badge)).toBeInTheDocument()
    expect(
      screen.queryByLabelText(strings.identifierLabel),
    ).not.toBeInTheDocument()
  })
})
