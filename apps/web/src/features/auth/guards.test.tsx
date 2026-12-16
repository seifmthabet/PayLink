import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { en } from '../../i18n/en'
import { getToken, saveToken } from './session'
import { canAccessPath } from './roles'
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

  it('enforces explicit per-role path allow-lists including customer sub-routes', () => {
    expect(canAccessPath('customer', '/wallet')).toBe(true)
    expect(canAccessPath('customer', '/pay')).toBe(true)
    expect(canAccessPath('customer', '/payments')).toBe(true)
    expect(canAccessPath('customer', '/payments/PL-2026-00000042?tab=1')).toBe(
      true,
    )
    expect(canAccessPath('customer', '/refunds')).toBe(true)
    expect(canAccessPath('customer', '/notifications')).toBe(true)
    expect(canAccessPath('customer', '/customers')).toBe(false)
    expect(canAccessPath('customer', '/support')).toBe(false)
    expect(canAccessPath('customer', '/admin')).toBe(false)

    expect(canAccessPath('agent', '/customers')).toBe(true)
    expect(canAccessPath('agent', '/pay')).toBe(true)
    expect(canAccessPath('agent', '/refunds')).toBe(false)
    expect(canAccessPath('agent', '/notifications')).toBe(false)
    expect(canAccessPath('support', '/customers')).toBe(false)
    expect(canAccessPath('support', '/support')).toBe(true)
    expect(canAccessPath('support', '/support/users')).toBe(true)
    expect(canAccessPath('support', '/support/payments')).toBe(true)
    expect(canAccessPath('support', '/support/refunds')).toBe(true)
    expect(canAccessPath('support', '/support/reconciliation')).toBe(true)
    expect(canAccessPath('support', '/payments/PL-1')).toBe(false)
    expect(canAccessPath('customer', '/support/users')).toBe(false)
    expect(canAccessPath('agent', '/support/refunds')).toBe(false)
    expect(canAccessPath('admin', '/support/reconciliation')).toBe(false)
    expect(canAccessPath('admin', '/customers')).toBe(false)
    expect(canAccessPath('admin', '/admin')).toBe(true)
    expect(canAccessPath('admin', '/admin/users')).toBe(true)
    expect(canAccessPath('admin', '/admin/promotions')).toBe(true)
    expect(canAccessPath('admin', '/admin/settings')).toBe(true)
    expect(canAccessPath('admin', '/admin/reconciliation')).toBe(true)
    expect(canAccessPath('admin', '/admin/audit-log')).toBe(true)
    expect(canAccessPath('support', '/admin/users')).toBe(false)
    expect(canAccessPath('customer', '/admin/settings')).toBe(false)
    expect(canAccessPath('agent', '/admin/audit-log')).toBe(false)
    expect(canAccessPath(undefined, '/wallet')).toBe(false)
  })

  it('stops an agent from opening customer refunds or notifications', async () => {
    await authenticateAs('agent@example.com')
    renderApp(['/refunds'])

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: en.auth.deniedTitle,
      }),
    ).toBeInTheDocument()
  })

  it('stops a customer from opening agent customer lookup', async () => {
    await authenticateAs('customer@example.com')
    renderApp(['/customers'])

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: en.auth.deniedTitle,
      }),
    ).toBeInTheDocument()
  })
})
