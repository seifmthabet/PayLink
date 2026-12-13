import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { en } from '../../i18n/en'
import { getToken, saveToken } from './session'
import { authenticateAs } from '../../test/auth'
import { renderApp } from '../../test/render'

describe('auth guards', () => {
  it('redirects an anonymous visitor to the login page', () => {
    renderApp(['/wallet'])

    expect(
      screen.getByRole('heading', { level: 1, name: 'Sign in' }),
    ).toBeInTheDocument()
  })

  it('stops a customer from opening the support area', async () => {
    await authenticateAs('customer@example.com')
    renderApp(['/support'])

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: en.auth.deniedTitle,
      }),
    ).toBeInTheDocument()
  })

  it('stops support from opening a customer wallet', async () => {
    await authenticateAs('support@example.com')
    renderApp(['/wallet'])

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: en.auth.deniedTitle,
      }),
    ).toBeInTheDocument()
  })

  it('stops a customer from opening the admin area', async () => {
    await authenticateAs('customer@example.com')
    renderApp(['/admin'])

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: en.auth.deniedTitle,
      }),
    ).toBeInTheDocument()
  })

  it('stops support from opening the admin area', async () => {
    await authenticateAs('support@example.com')
    renderApp(['/admin'])

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: en.auth.deniedTitle,
      }),
    ).toBeInTheDocument()
  })

  it('clears the session and returns to login on a 401', async () => {
    saveToken('expired-token')
    renderApp(['/wallet'])

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sign in' }),
    ).toBeInTheDocument()
    expect(getToken()).toBeNull()
  })
})
