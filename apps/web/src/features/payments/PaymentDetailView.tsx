import { useState } from 'react'
import { Button } from '../../components/Button'
import { PageTitle } from '../../components/PageTitle'
import { Spinner } from '../../components/Spinner'
import type { PaymentDetail } from '../../api/types'
import { en } from '../../i18n/en'
import { formatEgp } from '../../lib/money'
import {
  formatCheckedTime,
  formatPaymentDateTime,
} from './format'
import { PaymentStatusTag } from './PaymentStatusTag'
import { PaymentTimeline } from './PaymentTimeline'
import { paymentStatusView } from './status'

const strings = en.pages.paymentDetail

interface PaymentDetailViewProps {
  payment: PaymentDetail
  reference: string
  updating: boolean
  lastCheckedAt: number | null
  timedOut: boolean
  announcement: string
}

export function PaymentDetailView({
  payment,
  reference,
  updating,
  lastCheckedAt,
  timedOut,
  announcement,
}: PaymentDetailViewProps) {
  const [copied, setCopied] = useState(false)
  const view = paymentStatusView(payment.status)

  const copyReference = async () => {
    try {
      await navigator.clipboard?.writeText(reference)
    } catch {
      // Clipboard permission can be denied; the reference stays selectable.
    }
    setCopied(true)
  }

  return (
    <>
      <PageTitle
        title={`${strings.title} ${reference}`}
        description={strings.description}
        actions={
          <Button variant="ghost" onClick={() => void copyReference()}>
            {copied ? strings.copied : strings.copyReference}
          </Button>
        }
      />

      <section className="payment-detail" aria-labelledby="payment-status">
        <div className="payment-detail__status">
          <span id="payment-status">
            <PaymentStatusTag status={payment.status} />
          </span>
          {updating ? (
            <span className="payment-detail__checking">
              <Spinner size="sm" decorative />
              {strings.updating}
            </span>
          ) : null}
          {lastCheckedAt !== null ? (
            <span className="payment-detail__checked">
              {strings.lastChecked(formatCheckedTime(lastCheckedAt))}
            </span>
          ) : null}
        </div>

        <p className="payment-detail__explanation">{view.explanation}</p>

        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>

        {timedOut ? (
          <p className="payment-detail__notice" role="status">
            {strings.timeout}
          </p>
        ) : null}

        <dl className="payment-detail__grid">
          <div>
            <dt>{strings.amount}</dt>
            <dd className="money">{formatEgp(payment.amount ?? '0.00')}</dd>
          </div>
          <div>
            <dt>{strings.fee}</dt>
            <dd className="money">{formatEgp(payment.fee ?? '0.00')}</dd>
          </div>
          <div>
            <dt>{strings.total}</dt>
            <dd className="money payment-detail__total">
              {formatEgp(payment.total ?? '0.00')}
            </dd>
          </div>
          {payment.biller?.name ? (
            <div>
              <dt>{strings.biller}</dt>
              <dd>{payment.biller.name}</dd>
            </div>
          ) : null}
          {payment.service?.name ? (
            <div>
              <dt>{strings.service}</dt>
              <dd>{payment.service.name}</dd>
            </div>
          ) : null}
          {payment.billerReference ? (
            <div>
              <dt>{strings.billerReference}</dt>
              <dd className="money">{payment.billerReference}</dd>
            </div>
          ) : null}
          {payment.failureReason ? (
            <div>
              <dt>{strings.failureReason}</dt>
              <dd>{payment.failureReason}</dd>
            </div>
          ) : null}
          {payment.createdAt ? (
            <div>
              <dt>{strings.started}</dt>
              <dd>{formatPaymentDateTime(payment.createdAt)}</dd>
            </div>
          ) : null}
        </dl>
      </section>

      <section className="payment-history" aria-labelledby="payment-history">
        <h2 className="payment-history__heading" id="payment-history">
          {strings.historyTitle}
        </h2>
        <PaymentTimeline history={payment.history ?? []} />
      </section>
    </>
  )
}
