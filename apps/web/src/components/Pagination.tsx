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
