import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { Sidebar } from './Sidebar'

const items = [
  { label: 'Wallet', to: '/wallet' },
  { label: 'Payments', to: '/payments' },
]

function renderSidebar(onNavigate?: () => void) {
  render(
    <MemoryRouter initialEntries={['/wallet']}>
      <Sidebar items={items} onNavigate={onNavigate} />
    </MemoryRouter>,
  )
}

describe('Sidebar', () => {
  it('marks the active route and exposes a named navigation landmark', () => {
    renderSidebar()

    expect(
      screen.getByRole('navigation', { name: 'Main' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Wallet' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(
      screen.getByRole('link', { name: 'Payments' }),
    ).not.toHaveAttribute('aria-current', 'page')
  })

  it('moves the active state and notifies the caller after navigation', async () => {
    const onNavigate = vi.fn()
    renderSidebar(onNavigate)

    await userEvent.click(screen.getByRole('link', { name: 'Payments' }))

    expect(screen.getByRole('link', { name: 'Payments' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(screen.getByRole('link', { name: 'Wallet' })).not.toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(onNavigate).toHaveBeenCalledTimes(1)
  })
})
