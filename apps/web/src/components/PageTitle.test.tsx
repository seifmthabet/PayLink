import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PageTitle } from './PageTitle'

describe('PageTitle', () => {
  it('renders a level-one heading, description and actions', () => {
    render(
      <PageTitle
        title="Wallet"
        description="Your available balance."
        actions={<button type="button">Top up</button>}
      />,
    )

    expect(
      screen.getByRole('heading', { level: 1, name: 'Wallet' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Your available balance.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Top up' })).toBeInTheDocument()
  })
})
