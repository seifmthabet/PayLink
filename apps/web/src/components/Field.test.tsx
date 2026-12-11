import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Field } from './Field'

describe('Field', () => {
  it('links the label and hint to the input', () => {
    render(<Field label="Email" hint="Used for receipts." />)

    const input = screen.getByLabelText('Email')
    expect(input).toHaveAccessibleDescription('Used for receipts.')
  })

  it('marks an invalid input and describes the error', () => {
    render(<Field label="Amount" error="Enter an amount like 350.00." />)

    const input = screen.getByLabelText('Amount')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAccessibleDescription('Enter an amount like 350.00.')
  })

  it('keeps both hint and error in aria-describedby', () => {
    render(<Field label="Amount" hint="In EGP" error="Required" />)

    const input = screen.getByLabelText('Amount')
    const describedBy = input.getAttribute('aria-describedby')
    expect(describedBy?.split(' ')).toHaveLength(2)
  })
})
