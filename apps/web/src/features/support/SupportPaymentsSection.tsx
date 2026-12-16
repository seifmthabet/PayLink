import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { ErrorState } from '../../components/ErrorState'
import { Field } from '../../components/Field'
import { AmountDisplay, ReferenceId } from '../../components/Financial'
import { PaymentsIcon } from '../../components/Icons'
import { PagePagination } from '../../components/Pagination'
import { SkeletonCard } from '../../components/Skeleton'
import { Table } from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { requestIdOf, userMessage } from '../../api/errors'
import type { Payment, PaymentStatus } from '../../api/types'
import { en } from '../../i18n/en'
import { useUrlPagination } from '../../lib/pagination'
import { formatPaymentDateTime, humanizeCode } from '../payments/format'
import { PaymentStatusTag } from '../payments/PaymentStatusTag'
import { useSupportPaymentsQuery } from './queries'

const copy = en.pages.support.payments

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const STATUS_OPTIONS: Array<{ value: '' | PaymentStatus; label: string }> = [
  { value: '', label: copy.allStatuses },
  { value: 'COMPLETED', label: en.pages.paymentDetail.status.completed.label },
  {
    value: 'SENT_TO_BILLER',
    label: en.pages.paymentDetail.status.sentToBiller.label,
  },
  { value: 'FUNDS_HELD', label: 'Funds held' },
  { value: 'INITIATED', label: 'Initiated' },
  { value: 'UNKNOWN', label: en.pages.paymentDetail.status.unknown.label },
  { value: 'FAILED', label: en.pages.paymentDetail.status.failed.label },
  { value: 'REJECTED', label: en.pages.paymentDetail.status.rejected.label },
  { value: 'REFUNDED', label: en.pages.paymentDetail.status.refunded.label },
]

const VALID_STATUSES = new Set<string>(
  STATUS_OPTIONS.map((option) => option.value).filter(Boolean),
)

export function SupportPaymentsSection() {
  const { page, limit, setPage, setFilters, getFilter } = useUrlPagination()

  const activeCustomerId = getFilter('customerId')
  const rawStatus = getFilter('status')
  const activeStatus = VALID_STATUSES.has(rawStatus)
    ? (rawStatus as PaymentStatus)
    : undefined
  const activeFrom = getFilter('from')
  const activeTo = getFilter('to')

  const [customerIdDraft, setCustomerIdDraft] = useState(activeCustomerId)
  const [statusDraft, setStatusDraft] = useState<'' | PaymentStatus>(
    activeStatus ?? '',
  )
  const [fromDraft, setFromDraft] = useState(activeFrom)
  const [toDraft, setToDraft] = useState(activeTo)
  const [errors, setErrors] = useState<{ customerId?: string; date?: string }>(
    {},
  )

  const paymentsQuery = useSupportPaymentsQuery({
    page,
    limit,
    customerId: UUID_PATTERN.test(activeCustomerId)
      ? activeCustomerId
      : undefined,
    status: activeStatus,
    from: activeFrom ? `${activeFrom}T00:00:00.000Z` : undefined,
    to: activeTo ? `${activeTo}T23:59:59.999Z` : undefined,
  })

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmedCustomer = customerIdDraft.trim()
    const nextErrors: { customerId?: string; date?: string } = {}

    if (trimmedCustomer && !UUID_PATTERN.test(trimmedCustomer)) {
      nextErrors.customerId = copy.customerIdInvalid
    }
    if (fromDraft && toDraft && fromDraft > toDraft) {
      nextErrors.date = copy.dateRangeError
    }

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setFilters({
      customerId: trimmedCustomer || undefined,
      status: statusDraft || undefined,
      from: fromDraft || undefined,
      to: toDraft || undefined,
    })
  }

  const clearAll = () => {
    setCustomerIdDraft('')
    setStatusDraft('')
    setFromDraft('')
    setToDraft('')
    setErrors({})
    setFilters({
      customerId: undefined,
      status: undefined,
      from: undefined,
      to: undefined,
    })
  }

  const payments = paymentsQuery.data?.data ?? []
  const pagination = paymentsQuery.data?.pagination

  const columns: TableColumn<Payment>[] = [
    {
      key: 'reference',
      header: copy.columns.reference,
      render: (row) =>
        row.reference ? (
          <Link
            className="mono"
            to={`/support?reference=${encodeURIComponent(row.reference)}`}
          >
            {row.reference}
          </Link>
        ) : (
          '—'
        ),
    },
    {
      key: 'biller',
      header: copy.columns.biller,
      render: (row) => (
        <div>
          <p className="support-cell-primary">{row.billerCode ?? '—'}</p>
          {row.serviceCode ? (
            <p className="support-cell-meta">{humanizeCode(row.serviceCode)}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'customerId',
      header: copy.columns.customer,
      render: (row) =>
        row.customerId ? <ReferenceId value={row.customerId} /> : '—',
    },
    {
      key: 'total',
      header: copy.columns.total,
      align: 'end',
      numeric: true,
      render: (row) => (
        <AmountDisplay
          value={row.total ?? row.amount ?? '0.00'}
          currency={row.currency ?? undefined}
        />
      ),
    },
    {
      key: 'status',
      header: copy.columns.status,
      render: (row) => <PaymentStatusTag status={row.status} />,
    },
    {
      key: 'createdAt',
      header: copy.columns.createdAt,
      numeric: true,
      render: (row) => (
        <time className="tabular" dateTime={row.createdAt}>
          {formatPaymentDateTime(row.createdAt)}
        </time>
      ),
    },
    {
      key: 'inspect',
      header: copy.columns.actions,
      render: (row) =>
        row.reference ? (
          <Link
            className="btn btn--secondary btn--sm"
            to={`/support?reference=${encodeURIComponent(row.reference)}`}
          >
            {copy.inspect}
          </Link>
        ) : null,
    },
  ]

  return (
    <Card variant="elevated">
      <form className="support-toolbar" onSubmit={applyFilters} noValidate>
        <div className="support-toolbar__field">
          <Field
            label={copy.customerIdLabel}
            placeholder={copy.customerIdPlaceholder}
            error={errors.customerId}
            value={customerIdDraft}
            onChange={(event) => {
              setCustomerIdDraft(event.target.value)
              setErrors((prev) => ({ ...prev, customerId: undefined }))
            }}
            autoComplete="off"
            spellCheck={false}
          />
        </div>

        <div className="field">
          <label className="field__label" htmlFor="support-payments-status">
            {copy.statusLabel}
          </label>
          <select
            id="support-payments-status"
            className="field__input support-toolbar__select"
            value={statusDraft}
            onChange={(event) =>
              setStatusDraft(event.target.value as '' | PaymentStatus)
            }
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value || 'all'} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label className="field__label" htmlFor="support-payments-from">
            {copy.fromLabel}
          </label>
          <input
            id="support-payments-from"
            className="field__input"
            type="date"
            value={fromDraft}
            onChange={(event) => {
              setFromDraft(event.target.value)
              setErrors((prev) => ({ ...prev, date: undefined }))
            }}
          />
        </div>

        <div className="field">
          <label className="field__label" htmlFor="support-payments-to">
            {copy.toLabel}
          </label>
          <input
            id="support-payments-to"
            className="field__input"
            type="date"
            value={toDraft}
            aria-invalid={errors.date ? true : undefined}
            onChange={(event) => {
              setToDraft(event.target.value)
              setErrors((prev) => ({ ...prev, date: undefined }))
            }}
          />
        </div>

        <div className="support-toolbar__actions">
          <Button type="submit" loading={paymentsQuery.isFetching}>
            {copy.applyFilters}
          </Button>
          <Button type="button" variant="secondary" onClick={clearAll}>
            {copy.clearFilters}
          </Button>
        </div>
      </form>

      {errors.date ? (
        <p className="field__error support-notice" role="alert">
          {errors.date}
        </p>
      ) : null}

      {paymentsQuery.isPending ? (
        <SkeletonCard rows={3} />
      ) : paymentsQuery.isError && !paymentsQuery.data ? (
        <ErrorState
          message={userMessage(paymentsQuery.error)}
          requestId={requestIdOf(paymentsQuery.error)}
          onRetry={() => {
            void paymentsQuery.refetch()
          }}
        />
      ) : payments.length === 0 ? (
        <EmptyState
          icon={<PaymentsIcon size={20} />}
          title={copy.emptyTitle}
          description={copy.emptyDescription}
          action={
            activeCustomerId || activeStatus || activeFrom || activeTo ? (
              <Button variant="secondary" onClick={clearAll}>
                {copy.clearFilters}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Table
          ariaLabel={copy.tableLabel}
          columns={columns}
          rows={payments}
          getRowKey={(row, index) =>
            row.id ?? row.reference ?? `support-payment-${index}`
          }
          footer={
            <PagePagination
              pagination={pagination}
              loading={paymentsQuery.isFetching}
              onPageChange={setPage}
            />
          }
        />
      )}
    </Card>
  )
}
