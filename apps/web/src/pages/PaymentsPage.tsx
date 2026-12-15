import { Link } from 'react-router-dom'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { PayIcon, PaymentsIcon } from '../components/Icons'
import { PageTitle } from '../components/PageTitle'
import { Pagination } from '../components/Pagination'
import { SkeletonCard } from '../components/Skeleton'
import { userMessage } from '../api/errors'
import { en } from '../i18n/en'
import { useBillersQuery } from '../features/pay/queries'
import { PaymentList } from '../features/payments/PaymentList'
import { usePaymentsQuery } from '../features/payments/queries'
import '../features/payments/payments.css'

const strings = en.pages.payments

export function PaymentsPage() {
  const paymentsQuery = usePaymentsQuery()
  const billersQuery = useBillersQuery()

  const payments =
    paymentsQuery.data?.pages.flatMap((page) => page.data ?? []) ?? []
  const billerNames = Object.fromEntries(
    (billersQuery.data ?? []).map((biller) => [
      biller.code ?? '',
      biller.name ?? '',
    ]),
  )
  const listFailed = paymentsQuery.isError && !paymentsQuery.data

  return (
    <>
      <PageTitle
        title={strings.title}
        description={strings.description}
        actions={
          <Link className="btn btn--primary" to="/pay">
            <PayIcon size={16} />
            <span>{en.nav.pay}</span>
          </Link>
        }
      />

      {paymentsQuery.isPending ? (
        <div className="payment-skeletons">
          <SkeletonCard rows={2} />
          <SkeletonCard rows={2} />
        </div>
      ) : listFailed ? (
        <ErrorState
          title={strings.errorTitle}
          message={userMessage(paymentsQuery.error)}
          onRetry={() => {
            void paymentsQuery.refetch()
          }}
        />
      ) : payments.length === 0 ? (
        <EmptyState
          icon={<PaymentsIcon size={20} />}
          title={strings.emptyTitle}
          description={strings.emptyDescription}
          action={
            <Link className="btn btn--primary" to="/pay">
              {en.nav.pay}
            </Link>
          }
        />
      ) : (
        <>
          <PaymentList payments={payments} billerNames={billerNames} />

          {paymentsQuery.isFetchNextPageError ? (
            <div className="payment-list__more">
              <ErrorState
                message={userMessage(paymentsQuery.error)}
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
