import type { PaginationMeta } from '../api/types'
import { en } from '../i18n/en'
import { clampPage, paginationRange } from '../lib/pagination'
import { Button } from './Button'
import './Pagination.css'

interface PaginationProps {
  hasMore?: boolean
  loading?: boolean
  onLoadMore: () => void
  label?: string
  loadingLabel?: string
}

export function Pagination({
  hasMore = false,
  loading = false,
  onLoadMore,
  label = 'Load more',
  loadingLabel = 'Loading more…',
}: PaginationProps) {
  if (!hasMore) return null

  return (
    <div className="pagination">
      <Button variant="secondary" loading={loading} onClick={onLoadMore}>
        {loading ? loadingLabel : label}
      </Button>
    </div>
  )
}

interface PagePaginationProps {
  pagination?: PaginationMeta | null
  loading?: boolean
  onPageChange: (page: number) => void
}

const strings = en.components.pagination

export function PagePagination({
  pagination,
  loading = false,
  onPageChange,
}: PagePaginationProps) {
  const range = paginationRange(pagination)
  if (!range) return null

  const page = clampPage(range.page)
  const totalPages = Math.max(1, range.totalPages)

  if (totalPages <= 1 && range.total <= range.end) {
    return (
      <div className="page-pagination">
        <p className="page-pagination__summary tabular">
          {strings.showing(range.start, range.end, range.total)}
        </p>
      </div>
    )
  }

  return (
    <nav className="page-pagination" aria-label={strings.label}>
      <p className="page-pagination__summary tabular">
        {strings.showing(range.start, range.end, range.total)}
      </p>
      <div className="page-pagination__controls">
        <Button
          variant="secondary"
          size="sm"
          disabled={loading || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          {strings.previous}
        </Button>
        <span className="page-pagination__status tabular">
          {strings.pageOf(page, totalPages)}
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={loading || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          {strings.next}
        </Button>
      </div>
    </nav>
  )
}
