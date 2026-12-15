import { useState } from 'react'
import { Breadcrumbs } from '../../components/Breadcrumbs'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import {
  AmountDisplay,
  ReferenceId,
  StatusBanner,
} from '../../components/Financial'
import type { BannerTone } from '../../components/Financial'
import { CheckIcon, CopyIcon } from '../../components/Icons'
import { PageTitle } from '../../components/PageTitle'
import { Spinner } from '../../components/Spinner'
import type { PaymentDetail } from '../../api/types'
import { en } from '../../i18n/en'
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

function bannerToneForStatus(status: string | undefined): BannerTone {
  switch (status) {
    case 'COMPLETED':
      return 'success'
    case 'FAILED':
    case 'REJECTED':
      return 'error'
    case 'UNKNOWN':
      return 'unknown'
    case 'REFUNDED':
    default:
      return 'info'
  }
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
  const bannerTone = bannerToneForStatus(view.apiStatus)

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
      <Breadcrumbs
        items={[
          { label: en.nav.payments, to: '/payments' },
          { label: reference },
        ]}
      />

      <PageTitle
        title={`${strings.title} ${reference}`}
        description={strings.description}
        actions={
          <Button
            variant="secondary"
            icon={copied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
            onClick={() => void copyReference()}
          >
            {copied ? strings.copied : strings.copyReference}
          </Button>
        }
      />

      <Card variant="elevated" className="payment-detail">
        <section aria-labelledby="payment-status">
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

          <div className="payment-detail__banner">
            <StatusBanner
              tone={bannerTone}
              title={view.label}
              description={view.explanation}
            />
          </div>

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
              <dd>
                <AmountDisplay value={payment.amount ?? '0.00'} />
              </dd>
            </div>
            <div>
              <dt>{strings.fee}</dt>
              <dd>
                <AmountDisplay value={payment.fee ?? '0.00'} />
              </dd>
            </div>
            {payment.commission && payment.commission !== '0.00' ? (
              <div>
                <dt>{strings.commission}</dt>
                <dd>
                  <AmountDisplay value={payment.commission} />
                </dd>
              </div>
            ) : null}
            <div>
              <dt>{strings.total}</dt>
              <dd>
                <AmountDisplay value={payment.total ?? '0.00'} size="lg" />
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
                <dd>
                  <ReferenceId value={payment.billerReference} />
                </dd>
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
                <dd className="tabular">
                  {formatPaymentDateTime(payment.createdAt)}
                </dd>
              </div>
            ) : null}
          </dl>
        </section>
      </Card>

      <section className="payment-history" aria-labelledby="payment-history">
        <h2 className="payment-history__heading" id="payment-history">
          {strings.historyTitle}
        </h2>
        <Card>
          <PaymentTimeline history={payment.history ?? []} />
        </Card>
      </section>
    </>
  )
}
