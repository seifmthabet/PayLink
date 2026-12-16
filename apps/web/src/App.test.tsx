import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { landing } from './i18n/landing.en'
import { loginRequest } from './features/auth/api'
import { saveToken } from './features/auth/session'
import { renderApp } from './test/render'

describe('App routing', () => {
  it('renders the landing page for an anonymous visitor at the root', async () => {
    renderApp(['/'])

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: landing.hero.title,
      }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('navigation', { name: 'Main' }),
    ).not.toBeInTheDocument()
  })

  it('renders a 404 page for unknown paths', async () => {
    renderApp(['/not-a-page'])

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Page not found',
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Go to home' }),
    ).toHaveAttribute('href', '/')
  })

  it('renders a protected page inside the app shell for a signed-in user', async () => {
    const auth = await loginRequest({
      identifier: 'customer@example.com',
      password: 'password123',
    })
    saveToken(auth.accessToken ?? '')

    renderApp(['/design'])

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Design system' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('navigation', { name: 'Main' }),
    ).toBeInTheDocument()
  })

  it('renders a 404 page inside the shell for signed-in users on unknown paths', async () => {
    const auth = await loginRequest({
      identifier: 'customer@example.com',
      password: 'password123',
    })
    saveToken(auth.accessToken ?? '')

    renderApp(['/does-not-exist'])

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('navigation', { name: 'Main' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Go to your home page' }),
    ).toHaveAttribute('href', '/wallet')
  })
})
