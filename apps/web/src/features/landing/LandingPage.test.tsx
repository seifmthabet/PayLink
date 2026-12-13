import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { landing } from '../../i18n/landing.en'
import { authenticateAs } from '../../test/auth'
import { renderApp } from '../../test/render'

describe('LandingPage', () => {
  it('renders one h1, every section and the footer note', async () => {
    renderApp(['/'])

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: landing.hero.title,
      }),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)

    const sectionTitles = [
      landing.how.title,
      landing.bills.title,
      landing.reliable.title,
      landing.agents.title,
      landing.faq.title,
    ]

    for (const title of sectionTitles) {
      expect(
        screen.getByRole('heading', { level: 2, name: title }),
      ).toBeInTheDocument()
    }

    expect(screen.getByText(landing.footer.note)).toBeInTheDocument()
    expect(screen.getByText('352.50 EGP')).toBeInTheDocument()
    expect(screen.getByRole('banner')).toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content')
    expect(screen.getByRole('contentinfo')).toBeInTheDocument()
  })

  it('sends the primary and login actions to the right routes', async () => {
    renderApp(['/'])
    await screen.findByRole('heading', {
      level: 1,
      name: landing.hero.title,
    })

    const main = within(screen.getByRole('main'))
    expect(
      main.getByRole('link', { name: landing.hero.primary }),
    ).toHaveAttribute('href', '/register')
    expect(
      main.getByRole('link', { name: landing.hero.secondary }),
    ).toHaveAttribute('href', '/login')

    const header = within(screen.getByRole('banner'))
    expect(
      header.getByRole('link', { name: landing.nav.start }),
    ).toHaveAttribute('href', '/register')
    expect(
      header.getByRole('link', { name: landing.nav.login }),
    ).toHaveAttribute('href', '/login')
  })

  it('sends an authenticated visitor to the wallet', async () => {
    await authenticateAs('customer@example.com')
    renderApp(['/'])

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Wallet' }),
    ).toBeInTheDocument()
  })

  it('opens the mobile menu with the keyboard and closes it on Escape', async () => {
    const user = userEvent.setup()
    renderApp(['/'])
    await screen.findByRole('heading', {
      level: 1,
      name: landing.hero.title,
    })

    const button = screen.getByRole('button', { name: landing.nav.menu })
    expect(button).toHaveAttribute('aria-expanded', 'false')

    button.focus()
    await user.keyboard('{Enter}')

    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(
      screen.getByRole('navigation', { name: landing.nav.label }),
    ).toHaveAttribute('data-open', 'true')

    await user.tab()
    expect(
      screen.getByRole('link', { name: landing.nav.howItWorks }),
    ).toHaveFocus()

    await user.keyboard('{Escape}')

    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).toHaveFocus()
  })

  it('closes the menu when a navigation link is chosen', async () => {
    const user = userEvent.setup()
    renderApp(['/'])
    await screen.findByRole('heading', {
      level: 1,
      name: landing.hero.title,
    })

    const button = screen.getByRole('button', { name: landing.nav.menu })
    await user.click(button)

    const nav = screen.getByRole('navigation', { name: landing.nav.label })
    await user.click(
      within(nav).getByRole('link', { name: landing.nav.faq }),
    )

    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(nav).toHaveAttribute('data-open', 'false')
  })

  it('toggles FAQ answers with the keyboard', async () => {
    const user = userEvent.setup()
    renderApp(['/'])
    await screen.findByRole('heading', {
      level: 1,
      name: landing.hero.title,
    })

    const item = landing.faq.items[0]
    const summary = screen.getByText(item.question)
    const details = summary.closest('details')

    expect(details).not.toBeNull()
    expect(details).not.toHaveAttribute('open')

    summary.focus()
    await user.keyboard('{Enter}')

    expect(details).toHaveAttribute('open')
    expect(screen.getByText(item.answer)).toBeInTheDocument()

    await user.keyboard('{Enter}')

    expect(details).not.toHaveAttribute('open')
  })

  it('does not name real billers in the landing copy', () => {
    const copy = JSON.stringify(landing)

    expect(copy).not.toMatch(/fawry|vodafone/i)
  })
})
