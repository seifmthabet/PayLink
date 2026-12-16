import { Link } from 'react-router-dom'
import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { AmountDisplay } from '../components/Financial'
import { RefundsIcon } from '../components/Icons'
import { PageTitle } from '../components/PageTitle'
import { PagePagination } from '../components/Pagination'
import { SkeletonCard } from '../components/Skeleton'
import { Table } from '../components/Table'
import type { TableColumn } from '../components/Table'
import { Tag } from '../components/Tag'
import { requestIdOf, userMessage } from '../api/errors'
import { en } from '../i18n/en'
import { useUrlPagination } from '../lib/pagination'
import { formatPaymentDateTime } from '../features/payments/format'
import type { RefundRequest, RefundStatus } from '../features/refunds/api'
import { useMyRefundRequestsQuery } from '../features/refunds/queries'
import { refundStatusView } from '../features/refunds/status'
import '../features/refunds/refunds.css'

const strings = en.pages.refunds

const STATUS_OPTIONS: Array<{ value: '' | RefundStatus; label: string }> = [
  { value: '', label: strings.allStatuses },
  { value: 'pending', label: strings.status.pending },
  { value: 'approved', label: strings.status.approved },
  { value: 'rejected', label: strings.status.rejected },
]

const VALID_STATUSES = new Set<string>(
  STATUS_OPTIONS.map((option) => option.value).filter(Boolean),
)

export function RefundsPage() {
  const { page, limit, setPage, setFilters, getFilter } = useUrlPagination()
  const rawStatus = getFilter('status')
  const status = VALID_STATUSES.has(rawStatus)
    ? (rawStatus as RefundStatus)
    : undefined

  const refundsQuery = useMyRefundRequestsQuery(page, limit, status)
  const requests = refundsQuery.data?.data ?? []
  const pagination = refundsQuery.data?.pagination

  const columns: TableColumn<RefundRequest>[] = [
    {
      key: 'payment',
      header: strings.columns.payment,
      render: (row) =>
        row.paymentReference ? (
          <Link
            className="refunds-table__link mono"
            to={`/payments/${row.paymentReference}`}
          >
            {row.paymentReference}
          </Link>
        ) : (
          '—'
        ),
    },
    {
      key: 'reason',
      header: strings.columns.reason,
      render: (row) => {
        const reviewedTime = row.reviewedAt
          ? formatPaymentDateTime(row.reviewedAt)
          : ''
        return (
          <div>
            <p className="refunds-table__reason">{row.reason}</p>
            {row.reviewNotes ? (
              <p className="refunds-table__review">
                {`${strings.reviewNotesLabel}: ${row.reviewNotes}`}
              </p>
            ) : null}
            {reviewedTime ? (
              <p className="refunds-table__review tabular">
                {strings.reviewedLabel(reviewedTime)}
              </p>
            ) : null}
          </div>
        )
      },
    },
    {
      key: 'amount',
      header: strings.columns.amount,
      align: 'end',
      numeric: true,
      render: (row) => (
        <AmountDisplay
          value={row.amount ?? '0.00'}
          currency={en.common.currency}
        />
      ),
    },
    {
      key: 'status',
      header: strings.columns.status,
      render: (row) => {
        const view = refundStatusView(row.status)
        return <Tag tone={view.tone}>{view.label}</Tag>
      },
    },
    {
      key: 'createdAt',
      header: strings.columns.submitted,
      numeric: true,
      render: (row) => (
        <time className="tabular" dateTime={row.createdAt}>
          {formatPaymentDateTime(row.createdAt)}
        </time>
      ),
    },
  ]

  return (
    <>
      <PageTitle
        title={strings.title}
        description={strings.description}
        actions={
          <Link className="btn btn--secondary" to="/payments">
            {strings.browsePayments}
          </Link>
        }
      />

      <div className="refunds-toolbar">
        <span />
        <div className="refunds-toolbar__control">
          <label className="refunds-toolbar__label" htmlFor="refunds-status">
            {strings.statusFilterLabel}
          </label>
          <select
            id="refunds-status"
            className="field__input refunds-toolbar__select"
            value={status ?? ''}
            onChange={(event) => {
              const value = event.target.value
              setFilters({ status: value || undefined })
            }}
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value || 'all'} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {refundsQuery.isPending ? (
        <div className="payment-skeletons">
          <SkeletonCard rows={2} />
          <SkeletonCard rows={2} />
        </div>
      ) : refundsQuery.isError && !refundsQuery.data ? (
        <ErrorState
          message={userMessage(refundsQuery.error)}
          requestId={requestIdOf(refundsQuery.error)}
          onRetry={() => {
            void refundsQuery.refetch()
          }}
        />
      ) : requests.length === 0 ? (
        <EmptyState
          icon={<RefundsIcon size={20} />}
          title={status ? strings.filteredEmptyTitle : strings.emptyTitle}
          description={
            status ? strings.filteredEmptyDescription : strings.emptyDescription
          }
          action={
            status ? (
              <Button
                variant="secondary"
                onClick={() => setFilters({ status: undefined })}
              >
                {strings.clearFilter}
              </Button>
            ) : (
              <Link className="btn btn--secondary" to="/payments">
                {strings.browsePayments}
              </Link>
            )
          }
        />
      ) : (
        <Table
          ariaLabel={strings.tableLabel}
          columns={columns}
          rows={requests}
          getRowKey={(row, index) => row.id ?? row.paymentReference ?? `refund-${index}`}
          footer={
            <PagePagination
              pagination={pagination}
              loading={refundsQuery.isFetching}
              onPageChange={setPage}
            />
          }
        />
      )}
    </>
  )
}
