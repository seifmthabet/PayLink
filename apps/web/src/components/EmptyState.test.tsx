import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { EmptyState } from './EmptyState'

describe('EmptyState', () => {
  it('renders the title, description and action', async () => {
    const onAction = vi.fn()
    render(
      <EmptyState
        title="No payments yet"
        description="Paid bills will appear here."
        action={<button type="button" onClick={onAction}>Start</button>}
      />,
    )

    expect(screen.getByText('No payments yet')).toBeInTheDocument()
    expect(screen.getByText('Paid bills will appear here.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Start' }))
    expect(onAction).toHaveBeenCalledTimes(1)
  })
})
