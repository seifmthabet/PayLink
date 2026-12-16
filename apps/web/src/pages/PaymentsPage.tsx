import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { PayIcon, PaymentsIcon } from '../components/Icons'
import { PageTitle } from '../components/PageTitle'
import { Pagination } from '../components/Pagination'
import { SkeletonCard } from '../components/Skeleton'
import { requestIdOf, userMessage } from '../api/errors'
import type { PaymentStatus } from '../api/types'
import { en } from '../i18n/en'
import { useAuth } from '../features/auth/useAuth'
import { useBillersQuery } from '../features/pay/queries'
import { PaymentList } from '../features/payments/PaymentList'
import { usePaymentsQuery } from '../features/payments/queries'
import '../features/payments/payments.css'

const strings = en.pages.payments

const STATUS_OPTIONS: Array<{ value: '' | PaymentStatus; label: string }> = [
  { value: '', label: strings.allStatuses },
  { value: 'COMPLETED', label: en.pages.paymentDetail.status.completed.label },
  { value: 'SENT_TO_BILLER', label: en.pages.paymentDetail.status.sentToBiller.label },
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

export function PaymentsPage() {
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const rawStatus = searchParams.get('status') ?? ''
  const status = VALID_STATUSES.has(rawStatus)
    ? (rawStatus as PaymentStatus)
    : undefined

  const paymentsQuery = usePaymentsQuery(status)
  const billersQuery = useBillersQuery()

  const pages = paymentsQuery.data?.pages ?? []
  const payments = pages.flatMap((page) => page.data ?? [])
  const totalItems = pages[pages.length - 1]?.pagination?.totalItems
  const billerNames = Object.fromEntries(
    (billersQuery.data ?? []).map((biller) => [
      biller.code ?? '',
      biller.name ?? '',
    ]),
  )
  const listFailed = paymentsQuery.isError && !paymentsQuery.data
  const description =
    user?.role === 'agent' ? strings.agentDescription : strings.description

  const setStatusFilter = (nextStatus: PaymentStatus | undefined) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (!nextStatus) {
          next.delete('status')
        } else {
          next.set('status', nextStatus)
        }
        return next
      },
      { replace: true },
    )
  }

  return (
    <>
      <PageTitle
        title={strings.title}
        description={description}
        actions={
          <Link className="btn btn--primary" to="/pay">
            <PayIcon size={16} />
            <span>{en.nav.pay}</span>
          </Link>
        }
      />

      <div className="payments-toolbar">
        {typeof totalItems === 'number' && payments.length > 0 ? (
          <p className="payments-toolbar__summary tabular">
            {strings.showingSummary(payments.length, totalItems)}
          </p>
        ) : (
          <span />
        )}
        <div className="payments-toolbar__control">
          <label className="payments-toolbar__label" htmlFor="payments-status">
            {strings.statusFilterLabel}
          </label>
          <select
            id="payments-status"
            className="field__input payments-toolbar__select"
            value={status ?? ''}
            onChange={(event) => {
              const value = event.target.value
              setStatusFilter(value ? (value as PaymentStatus) : undefined)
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

      {paymentsQuery.isPending ? (
        <div className="payment-skeletons">
          <SkeletonCard rows={2} />
          <SkeletonCard rows={2} />
        </div>
      ) : listFailed ? (
        <ErrorState
          title={strings.errorTitle}
          message={userMessage(paymentsQuery.error)}
          requestId={requestIdOf(paymentsQuery.error)}
          onRetry={() => {
            void paymentsQuery.refetch()
          }}
        />
      ) : payments.length === 0 ? (
        <EmptyState
          icon={<PaymentsIcon size={20} />}
          title={status ? strings.filteredEmptyTitle : strings.emptyTitle}
          description={
            status ? strings.filteredEmptyDescription : strings.emptyDescription
          }
          action={
            status ? (
              <Button
                variant="secondary"
                onClick={() => setStatusFilter(undefined)}
              >
                {strings.clearFilter}
              </Button>
            ) : (
              <Link className="btn btn--primary" to="/pay">
                {en.nav.pay}
              </Link>
            )
          }
        />
      ) : (
        <>
          <PaymentList
            payments={payments}
            billerNames={billerNames}
            showCommission={user?.role === 'agent'}
          />

          {paymentsQuery.isFetchNextPageError ? (
            <div className="payment-list__more">
              <ErrorState
                message={userMessage(paymentsQuery.error)}
                requestId={requestIdOf(paymentsQuery.error)}
                onRetry={() => {
                  void paymentsQuery.fetchNextPage()
                }}
              />
            </div>
          ) : null}

          <Pagination
            hasMore={paymentsQuery.hasNextPage}
            loading={paymentsQuery.isFetchingNextPage}
            label={strings.loadMore}
            loadingLabel={strings.loadingMore}
            onLoadMore={() => {
              void paymentsQuery.fetchNextPage()
            }}
          />
        </>
      )}
    </>
  )
}
