import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { DotBadge, NumericBadge } from './Badge'
import { Breadcrumbs } from './Breadcrumbs'
import { Card } from './Card'
import { Dialog } from './Dialog'
import { Table } from './Table'

describe('Design system components', () => {
  it('renders numeric and dot badges', () => {
    render(
      <>
        <NumericBadge count={120} tone="primary" label="120 alerts" />
        <DotBadge tone="unknown" label="Confirmation pending" />
      </>,
    )

    expect(screen.getByLabelText('120 alerts')).toHaveTextContent('99+')
    expect(screen.getByText('Confirmation pending')).toBeInTheDocument()
  })

  it('renders Card variants and selected state', () => {
    render(
      <Card variant="elevated" selected>
        Summary
      </Card>,
    )
    const card = screen.getByText('Summary')
    expect(card).toHaveClass('card--elevated', 'card--selected')
  })

  it('renders interactive and selectable Table variants', async () => {
    const user = userEvent.setup()
    const onToggleRow = vi.fn()
    const onToggleAll = vi.fn()

    render(
      <Table
        ariaLabel="Payments"
        variant="selectable"
        rows={[{ id: 'r1', ref: 'PL-1' }]}
        getRowKey={(row) => row.id}
        selectedKeys={new Set()}
        onToggleRow={onToggleRow}
        onToggleAll={onToggleAll}
        columns={[
          { key: 'ref', header: 'Reference', render: (row) => row.ref },
        ]}
      />,
    )

    await user.click(screen.getByLabelText('Select row r1'))
    expect(onToggleRow).toHaveBeenCalledWith('r1')
  })

  it('renders Breadcrumbs and Dialog with Escape close', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()

    render(
      <MemoryRouter>
        <Breadcrumbs
          items={[{ label: 'Payments', to: '/payments' }, { label: 'PL-1' }]}
        />
        <Dialog open title="Confirm" onClose={onClose}>
          <p>Dialog body</p>
        </Dialog>
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Payments' })).toHaveAttribute(
      'href',
      '/payments',
    )
    expect(screen.getByRole('dialog', { name: 'Confirm' })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
