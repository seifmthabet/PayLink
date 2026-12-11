import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { loginRequest } from './features/auth/api'
import { saveToken } from './features/auth/session'
import { renderApp } from './test/render'

describe('App routing', () => {
  it('redirects an anonymous root to the login page', () => {
    renderApp(['/'])

    expect(
      screen.getByRole('heading', { level: 1, name: 'Sign in' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('navigation', { name: 'Main' }),
    ).not.toBeInTheDocument()
  })

  it('redirects unknown paths to the role home', () => {
    renderApp(['/not-a-page'])

    expect(
      screen.getByRole('heading', { level: 1, name: 'Sign in' }),
    ).toBeInTheDocument()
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
})
