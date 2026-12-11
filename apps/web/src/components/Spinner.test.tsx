import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Spinner } from './Spinner'

describe('Spinner', () => {
  it('announces itself as a status', () => {
    render(<Spinner />)

    const spinner = screen.getByRole('status', { name: 'Loading' })
    expect(spinner).toHaveClass('spinner--md')
  })

  it('supports the small size and a custom label', () => {
    render(<Spinner size="sm" label="Saving" />)

    expect(screen.getByRole('status', { name: 'Saving' })).toHaveClass(
      'spinner--sm',
    )
  })
})
