import { useState } from 'react'
import { Link } from 'react-router-dom'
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
import { Tag } from '../../components/Tag'
import { Toast } from '../../components/Toast'
import type { PaymentDetail, RefundRequest } from '../../api/types'
import { en } from '../../i18n/en'
import { refundStatusView } from '../refunds/status'
import {
  formatCheckedTime,
  formatPaymentDateTime,
} from './format'
import { PaymentStatusTag } from './PaymentStatusTag'
import { PaymentTimeline } from './PaymentTimeline'
import { paymentStatusView } from './status'
import '../refunds/refunds.css'

const strings = en.pages.paymentDetail

interface PaymentDetailViewProps {
  payment: PaymentDetail
  reference: string
  updating: boolean
  lastCheckedAt: number | null
  timedOut: boolean
  refreshFailed?: boolean
  announcement: string
  onRefresh?: () => void
  showCommission?: boolean
  canRequestRefund?: boolean
  existingRefund?: RefundRequest | null
  refundToast?: string | null
  onDismissRefundToast?: () => void
  onRequestRefund?: () => void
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
  refreshFailed = false,
  announcement,
  onRefresh,
  showCommission = false,
  canRequestRefund = false,
  existingRefund = null,
  refundToast = null,
  onDismissRefundToast,
  onRequestRefund,
}: PaymentDetailViewProps) {
  const [copied, setCopied] = useState(false)
  const view = paymentStatusView(payment.status)
  const bannerTone = bannerToneForStatus(view.apiStatus)
  const refundStatus = existingRefund?.status
  const canOpenRefundDialog =
    canRequestRefund &&
    Boolean(onRequestRefund) &&
    refundStatus !== 'pending' &&
    refundStatus !== 'approved'
  const refundView = refundStatus ? refundStatusView(refundStatus) : null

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

      {refundToast ? (
        <div className="payment-detail__toast">
          <Toast
            tone="success"
            message={refundToast}
            onDismiss={onDismissRefundToast}
          />
        </div>
      ) : null}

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
            {!view.final && onRefresh ? (
              <Button
                variant="secondary"
                size="sm"
                loading={updating}
                onClick={onRefresh}
              >
                {updating ? strings.checkingStatus : strings.checkStatus}
              </Button>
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

          {refreshFailed && !timedOut ? (
            <p className="payment-detail__notice" role="status">
              {strings.pollError}
            </p>
          ) : null}

          <dl className="payment-detail__grid">
            <div>
              <dt>{strings.amount}</dt>
              <dd>
                <AmountDisplay
                  value={payment.amount ?? '0.00'}
                  currency={payment.currency ?? undefined}
                />
              </dd>
            </div>
            <div>
              <dt>{strings.fee}</dt>
              <dd>
                <AmountDisplay
                  value={payment.fee ?? '0.00'}
                  currency={payment.currency ?? undefined}
                />
              </dd>
            </div>
            {showCommission && payment.commission && payment.commission !== '0.00' ? (
              <div>
                <dt>{strings.commission}</dt>
                <dd>
                  <AmountDisplay
                    value={payment.commission}
                    currency={payment.currency ?? undefined}
                  />
                </dd>
              </div>
            ) : null}
            <div>
              <dt>{strings.total}</dt>
              <dd>
                <AmountDisplay
                  value={payment.total ?? '0.00'}
                  currency={payment.currency ?? undefined}
                  size="lg"
                />
              </dd>
            </div>
            {payment.biller?.name || payment.biller?.code ? (
              <div>
                <dt>{strings.biller}</dt>
                <dd>{payment.biller.name ?? payment.biller.code}</dd>
              </div>
            ) : null}
            {payment.service?.name ? (
              <div>
                <dt>{strings.service}</dt>
                <dd>{payment.service.name}</dd>
              </div>
            ) : null}
            {payment.initiatedBy ? (
              <div>
                <dt>{strings.initiatedBy}</dt>
                <dd>{strings.initiator[payment.initiatedBy]}</dd>
              </div>
            ) : null}
            {payment.billAccountRef ? (
              <div>
                <dt>{strings.billAccountRef}</dt>
                <dd>
                  <ReferenceId value={payment.billAccountRef} />
                </dd>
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
            {payment.updatedAt && payment.updatedAt !== payment.createdAt ? (
              <div>
                <dt>{strings.updated}</dt>
                <dd className="tabular">
                  {formatPaymentDateTime(payment.updatedAt)}
                </dd>
              </div>
            ) : null}
          </dl>

          {existingRefund || canOpenRefundDialog ? (
            <div className="payment-detail__refund">
              {existingRefund && refundView ? (
                <div className="payment-detail__refund-info">
                  <div className="payment-detail__refund-meta">
                    <span>{strings.refund.existingTitle}</span>
                    <Tag tone={refundView.tone}>{refundView.label}</Tag>
                    <Link to="/refunds">{strings.refund.viewAll}</Link>
                  </div>
                  {refundStatus && refundStatus in strings.refund.statusNote ? (
                    <p className="payment-notifications__message">
                      {
                        strings.refund.statusNote[
                          refundStatus as keyof typeof strings.refund.statusNote
                        ]
                      }
                    </p>
                  ) : null}
                  {existingRefund.reviewNotes ? (
                    <p className="payment-notifications__message">
                      {`${en.pages.refunds.reviewNotesLabel}: ${existingRefund.reviewNotes}`}
                    </p>
                  ) : null}
                </div>
              ) : (
                <div className="payment-detail__refund-info">
                  <p className="payment-notifications__message">
                    {strings.refund.dialogDescription}
                  </p>
                </div>
              )}

              {canOpenRefundDialog ? (
                <Button variant="secondary" onClick={onRequestRefund}>
                  {strings.refund.action}
                </Button>
              ) : null}
            </div>
          ) : null}
        </section>
      </Card>

      {(payment.notifications ?? []).length > 0 ? (
        <section
          className="payment-history"
          aria-labelledby="payment-notifications"
        >
          <h2 className="payment-history__heading" id="payment-notifications">
            {strings.notificationsTitle}
          </h2>
          <Card>
            <ul className="payment-notifications">
              {(payment.notifications ?? []).map((notification, index) => (
                <li
                  className="payment-notifications__item"
                  key={notification.id ?? index}
                >
                  <div>
                    <p className="payment-notifications__title">
                      {notification.title ?? notification.type?.toUpperCase()}
                    </p>
                    {notification.message ? (
                      <p className="payment-notifications__message">
                        {notification.message}
                      </p>
                    ) : null}
                  </div>
                  <time
                    className="payment-notifications__time tabular"
                    dateTime={notification.createdAt}
                  >
                    {formatPaymentDateTime(notification.createdAt)}
                  </time>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ) : null}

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
