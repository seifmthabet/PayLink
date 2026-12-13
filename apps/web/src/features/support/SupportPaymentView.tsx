import { Tag } from '../../components/Tag'
import type { PaymentDetail } from '../../api/types'
import { en } from '../../i18n/en'
import { formatEgp } from '../../lib/money'
import { formatPaymentDateTime } from '../payments/format'
import { PaymentStatusTag } from '../payments/PaymentStatusTag'
import { PaymentTimeline } from '../payments/PaymentTimeline'
import { paymentStatusView } from '../payments/status'

const strings = en.pages.support

interface SupportPaymentViewProps {
  payment: PaymentDetail
}

function signedAmount(direction: string | undefined, amount: string): string {
  return `${direction === 'debit' ? '-' : '+'}${formatEgp(amount)}`
}

function notificationTone(status: string | undefined) {
  if (status === 'sent') return 'green' as const
  if (status === 'pending') return 'yellow' as const
  return 'red' as const
}

export function SupportPaymentView({ payment }: SupportPaymentViewProps) {
  const view = paymentStatusView(payment.status)
  const ledger = payment.ledgerEntries ?? []
  const notifications = payment.notifications ?? []

  return (
    <div className="support-payment">
      <div className="support-payment__head">
        <div>
          <h2 className="support-heading">
            {strings.paymentTitle}{' '}
            <span className="money">{payment.reference}</span>
          </h2>
          <p className="support-note">{view.explanation}</p>
        </div>
        <PaymentStatusTag status={payment.status} />
      </div>

      <dl className="support-grid">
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
          <dd className="money">{formatEgp(payment.total ?? '0.00')}</dd>
        </div>
        <div>
          <dt>{strings.biller}</dt>
          <dd>
            {payment.biller?.name ?? strings.unknownValue}
            {payment.service?.name ? ` · ${payment.service.name}` : ''}
          </dd>
        </div>
        {payment.customerId ? (
          <div>
            <dt>{strings.customer}</dt>
            <dd className="money">{payment.customerId}</dd>
          </div>
        ) : null}
      </dl>

      <section aria-labelledby="support-history">
        <h3 className="support-subheading" id="support-history">
          {strings.historyTitle}
        </h3>
        <PaymentTimeline history={payment.history ?? []} />
      </section>

      <section aria-labelledby="support-ledger">
        <h3 className="support-subheading" id="support-ledger">
          {strings.ledgerTitle}
        </h3>
        {ledger.length === 0 ? (
          <p className="support-note">{strings.ledgerEmpty}</p>
        ) : (
          <ul className="support-rows">
            {ledger.map((entry, index) => (
              <li className="support-row" key={entry.id ?? index}>
                <span className="support-row__main">
                  <span>{entry.entryType ?? strings.unknownValue}</span>
                  <span className="support-row__meta">
                    {entry.walletType ?? strings.unknownValue} ·{' '}
                    {entry.bucket ?? strings.unknownValue}
                  </span>
                </span>
                <span className="support-row__side">
                  <span className="money">
                    {signedAmount(entry.direction, entry.amount ?? '0.00')}
                  </span>
                  <span className="support-row__meta">
                    {formatPaymentDateTime(entry.createdAt)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="support-notifications">
        <h3 className="support-subheading" id="support-notifications">
          {strings.notificationsTitle}
        </h3>
        {notifications.length === 0 ? (
          <p className="support-note">{strings.notificationsEmpty}</p>
        ) : (
          <ul className="support-rows">
            {notifications.map((notification, index) => (
              <li className="support-row" key={notification.id ?? index}>
                <span className="support-row__main">
                  <span>
                    {strings.channels[notification.type ?? 'sms'] ??
                      strings.unknownValue}
                  </span>
                  <span className="support-row__meta">
                    {notification.title ?? ''}
                    {notification.title ? ' · ' : ''}
                    {formatPaymentDateTime(notification.createdAt)}
                  </span>
                </span>
                <Tag tone={notificationTone(notification.status)}>
                  {strings.notificationStatus[
                    notification.status ?? 'failed'
                  ] ?? strings.unknownValue}
                </Tag>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
