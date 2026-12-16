import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { PageTitle } from '../components/PageTitle'
import { Spinner } from '../components/Spinner'
import { AppError, requestIdOf, userMessage } from '../api/errors'
import { en } from '../i18n/en'
import { useAuth } from '../features/auth/useAuth'
import { RefundRequestDialog } from '../features/refunds/RefundRequestDialog'
import { usePaymentRefundRequestQuery } from '../features/refunds/queries'
import { walletKeys } from '../features/wallet/queries'
import { PaymentDetailView } from '../features/payments/PaymentDetailView'
import {
  paymentKeys,
  usePaymentQuery,
} from '../features/payments/queries'
import { usePaymentPolling } from '../features/payments/usePaymentPolling'
import '../features/payments/payments.css'

const strings = en.pages.paymentDetail

export function PaymentDetailPage() {
  const { reference } = useParams<{ reference: string }>()

  if (!reference) {
    return (
      <>
        <PageTitle title={strings.title} />
        <EmptyState
          title={strings.notFoundTitle}
          description={strings.missingReference}
          action={<Link to="/payments">{strings.backToPayments}</Link>}
        />
      </>
    )
  }

  return <PaymentDetailRoute key={reference} reference={reference} />
}

function PaymentDetailRoute({ reference }: { reference: string }) {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const isCustomer = user?.role === 'customer'

  const [refundDialogOpen, setRefundDialogOpen] = useState(false)
  const [refundToast, setRefundToast] = useState<string | null>(null)

  const paymentQuery = usePaymentQuery(reference)
  const payment = paymentQuery.data

  const refundEligible = isCustomer && payment?.status === 'COMPLETED'
  const refundQuery = usePaymentRefundRequestQuery(
    reference,
    isCustomer &&
      Boolean(payment) &&
      (payment?.status === 'COMPLETED' || payment?.status === 'REFUNDED'),
  )

  const polling = usePaymentPolling({
    status: payment?.status,
    refetch: paymentQuery.refetch,
    onStatusChange: () => {
      void queryClient.invalidateQueries({ queryKey: walletKeys.all })
      void queryClient.invalidateQueries({ queryKey: paymentKeys.list })
    },
  })

  if (paymentQuery.isPending) {
    return (
      <>
        <PageTitle title={`${strings.title} ${reference}`} />
        <div className="payment-loading">
          <Spinner size="sm" decorative />
          <p>{en.common.loading}…</p>
        </div>
      </>
    )
  }

  if (paymentQuery.isError || !payment) {
    const missing =
      paymentQuery.error instanceof AppError &&
      paymentQuery.error.status === 404

    return (
      <>
        <PageTitle title={`${strings.title} ${reference}`} />
        {missing ? (
          <EmptyState
            title={strings.notFoundTitle}
            description={strings.notFoundDescription}
            action={<Link to="/payments">{strings.backToPayments}</Link>}
          />
        ) : (
          <ErrorState
            message={userMessage(paymentQuery.error)}
            requestId={requestIdOf(paymentQuery.error)}
            onRetry={() => {
              void paymentQuery.refetch()
            }}
          />
        )}
      </>
    )
  }

  const existingRefund = refundQuery.data ?? null

  return (
    <>
      <PaymentDetailView
        payment={payment}
        reference={reference}
        updating={paymentQuery.isFetching && !polling.timedOut}
        lastCheckedAt={polling.lastCheckedAt}
        timedOut={polling.timedOut}
        refreshFailed={paymentQuery.isRefetchError}
        announcement={polling.announcement}
        onRefresh={() => {
          void paymentQuery.refetch()
        }}
        showCommission={user?.role === 'agent'}
        canRequestRefund={refundEligible}
        existingRefund={existingRefund}
        refundToast={refundToast}
        onDismissRefundToast={() => setRefundToast(null)}
        onRequestRefund={() => {
          setRefundToast(null)
          setRefundDialogOpen(true)
        }}
      />

      {refundEligible ? (
        <RefundRequestDialog
          open={refundDialogOpen}
          reference={reference}
          amount={payment.total ?? payment.amount ?? '0.00'}
          currency={payment.currency ?? undefined}
          onClose={() => setRefundDialogOpen(false)}
          onSubmitted={() => {
            setRefundDialogOpen(false)
            setRefundToast(strings.refund.submittedToast)
          }}
        />
      ) : null}
    </>
  )
}
