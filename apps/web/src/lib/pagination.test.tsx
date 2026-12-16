import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { PagePagination } from '../components/Pagination'
import { Table } from '../components/Table'
import {
  clampLimit,
  clampPage,
  listQueryKey,
  nextPageFromMeta,
  paginationRange,
  useUrlPagination,
} from './pagination'

function UrlPaginationHarness() {
  const { page, limit, setPage, setLimit, setFilters, getFilter } =
    useUrlPagination()
  const location = useLocation()

  return (
    <div>
      <p data-testid="state">{`${page}|${limit}|${getFilter('status')}|${location.search}`}</p>
      <button type="button" onClick={() => setPage(3)}>
        Go page 3
      </button>
      <button type="button" onClick={() => setLimit(250)}>
        Set huge limit
      </button>
      <button
        type="button"
        onClick={() => setFilters({ status: 'COMPLETED', q: '' })}
      >
        Filter completed
      </button>
    </div>
  )
}

describe('pagination utilities', () => {
  it('clamps page and limit within OpenAPI 1.1.0 bounds', () => {
    expect(clampPage(undefined)).toBe(1)
    expect(clampPage('0')).toBe(1)
    expect(clampPage(-4)).toBe(1)
    expect(clampPage('5')).toBe(5)

    expect(clampLimit(undefined)).toBe(20)
    expect(clampLimit('0')).toBe(20)
    expect(clampLimit('500')).toBe(100)
    expect(clampLimit('25')).toBe(25)
  })

  it('computes next page, display range, and stable list query keys', () => {
    expect(
      nextPageFromMeta({ page: 1, limit: 20, totalItems: 25, totalPages: 2 }),
    ).toBe(2)
    expect(
      nextPageFromMeta({ page: 2, limit: 20, totalItems: 25, totalPages: 2 }),
    ).toBeUndefined()

    expect(
      paginationRange({ page: 2, limit: 20, totalItems: 45, totalPages: 3 }),
    ).toEqual({
      start: 21,
      end: 40,
      total: 45,
      page: 2,
      totalPages: 3,
    })

    expect(
      listQueryKey('payments', { status: 'COMPLETED', q: undefined, page: 1 }),
    ).toEqual(['payments', 'list', { page: 1, status: 'COMPLETED' }])
  })

  it('syncs page, limit, and filters with URL search params', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/items?page=0&limit=500']}>
        <Routes>
          <Route path="/items" element={<UrlPaginationHarness />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(screen.getByTestId('state')).toHaveTextContent('1|100||?page=0&limit=500')

    await user.click(screen.getByRole('button', { name: 'Go page 3' }))
    expect(screen.getByTestId('state')).toHaveTextContent('3|100||?page=3&limit=500')

    await user.click(screen.getByRole('button', { name: 'Filter completed' }))
    expect(screen.getByTestId('state')).toHaveTextContent(
      '1|100|COMPLETED|?limit=500&status=COMPLETED',
    )

    await user.click(screen.getByRole('button', { name: 'Set huge limit' }))
    expect(screen.getByTestId('state')).toHaveTextContent(
      '1|100|COMPLETED|?limit=100&status=COMPLETED',
    )
  })

  it('renders PagePagination inside Table footer and handles page navigation', async () => {
    const user = userEvent.setup()
    const onPageChange = vi.fn()

    render(
      <Table
        ariaLabel="Audit log"
        rows={[{ id: '1', action: 'USER_BLOCKED' }]}
        getRowKey={(row) => row.id}
        columns={[
          { key: 'action', header: 'Action', render: (row) => row.action },
        ]}
        footer={
          <PagePagination
            pagination={{ page: 2, limit: 20, totalItems: 45, totalPages: 3 }}
            onPageChange={onPageChange}
          />
        }
      />,
    )

    expect(screen.getByText('Showing 21–40 of 45')).toBeInTheDocument()
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Previous' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))

    expect(onPageChange).toHaveBeenNthCalledWith(1, 1)
    expect(onPageChange).toHaveBeenNthCalledWith(2, 3)
  })
})
