import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { App } from './App'

describe('App routing', () => {
  it('redirects the root to the wallet page', () => {
    window.history.pushState({}, '', '/')
    render(<App />)

    expect(
      screen.getByRole('heading', { level: 1, name: 'Wallet' }),
    ).toBeInTheDocument()
  })

  it('renders the design page inside the app shell', () => {
    window.history.pushState({}, '', '/design')
    render(<App />)

    expect(
      screen.getByRole('heading', { level: 1, name: 'Design system' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('navigation', { name: 'Main' }),
    ).toBeInTheDocument()
  })

  it('renders auth pages without the sidebar', () => {
    window.history.pushState({}, '', '/login')
    render(<App />)

    expect(
      screen.getByRole('heading', { level: 1, name: 'Sign in' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('navigation', { name: 'Main' }),
    ).not.toBeInTheDocument()
  })
})
