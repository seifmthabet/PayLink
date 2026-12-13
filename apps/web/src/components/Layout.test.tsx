import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { Layout } from './Layout'

const items = [
  { label: 'Wallet', to: '/wallet' },
  { label: 'Payments', to: '/payments' },
]

function renderLayout() {
  return render(
    <MemoryRouter>
      <Layout sidebarItems={items}>
        <p>Page content</p>
      </Layout>
    </MemoryRouter>,
  )
}

describe('Layout', () => {
  it('renders the page content and a collapsed mobile sidebar', () => {
    renderLayout()

    expect(screen.getByRole('main')).toHaveTextContent('Page content')
    expect(screen.getByRole('button', { name: 'Menu' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(
      screen.getByRole('link', { name: 'Skip to content' }),
    ).toHaveAttribute('href', '#main-content')
  })

  it('opens the sidebar from the menu button', async () => {
    renderLayout()

    const menu = screen.getByRole('button', { name: 'Menu' })
    await userEvent.click(menu)

    expect(menu).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('complementary')).toHaveAttribute(
      'data-open',
      'true',
    )
  })

  it('closes from the drawer close button', async () => {
    renderLayout()

    await userEvent.click(screen.getByRole('button', { name: 'Menu' }))
    await userEvent.click(screen.getByRole('button', { name: 'Close menu' }))

    const menu = screen.getByRole('button', { name: 'Menu' })
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    expect(menu).toHaveFocus()
  })

  it('closes on Escape and returns focus to the menu button', async () => {
    renderLayout()

    const menu = screen.getByRole('button', { name: 'Menu' })
    await userEvent.click(menu)
    await userEvent.keyboard('{Escape}')

    expect(menu).toHaveAttribute('aria-expanded', 'false')
    expect(menu).toHaveFocus()
  })

  it('closes after a sidebar link is used', async () => {
    renderLayout()

    const menu = screen.getByRole('button', { name: 'Menu' })
    await userEvent.click(menu)
    await userEvent.click(screen.getByRole('link', { name: 'Wallet' }))

    expect(menu).toHaveAttribute('aria-expanded', 'false')
  })
})
