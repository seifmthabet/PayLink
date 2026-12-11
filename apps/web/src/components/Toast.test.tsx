import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Toast } from './Toast'

describe('Toast', () => {
  it('is a polite live region with the message', () => {
    render(<Toast message="Payment saved." tone="success" />)

    const toast = screen.getByRole('status')
    expect(toast).toHaveAttribute('aria-live', 'polite')
    expect(toast).toHaveTextContent('Payment saved.')
    expect(toast).toHaveClass('toast--success')
  })

  it('dismisses when the close button is used', async () => {
    const onDismiss = vi.fn()
    render(<Toast message="Saved." onDismiss={onDismiss} />)

    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})
