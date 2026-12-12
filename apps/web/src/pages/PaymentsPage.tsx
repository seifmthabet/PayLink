import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { PageTitle } from '../components/PageTitle'
import { Spinner } from '../components/Spinner'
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
      <PageTitle title={strings.title} description={strings.description} />

      {paymentsQuery.isPending ? (
        <div className="payment-loading">
          <Spinner size="sm" decorative />
          <p>{en.common.loading}…</p>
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
          title={strings.emptyTitle}
          description={strings.emptyDescription}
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

          {paymentsQuery.hasNextPage ? (
            <div className="payment-list__more">
              <Button
                variant="ghost"
                loading={paymentsQuery.isFetchingNextPage}
                onClick={() => {
                  void paymentsQuery.fetchNextPage()
                }}
              >
                {paymentsQuery.isFetchingNextPage
                  ? strings.loadingMore
                  : strings.loadMore}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </>
  )
}
