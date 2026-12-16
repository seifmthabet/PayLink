import { AmountDisplay, ReferenceId } from '../../components/Financial'
import { Table } from '../../components/Table'
import { Tag } from '../../components/Tag'
import type { SupportPaymentDetail } from '../../api/types'
import { en } from '../../i18n/en'
import { formatPaymentDateTime } from '../payments/format'
import { PaymentStatusTag } from '../payments/PaymentStatusTag'
import { PaymentTimeline } from '../payments/PaymentTimeline'
import { paymentStatusView } from '../payments/status'

const strings = en.pages.support

interface SupportPaymentViewProps {
  payment: SupportPaymentDetail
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
  const events = payment.eventPublications ?? []
  const currency = payment.currency ?? undefined

  return (
    <div className="support-payment">
      <div className="support-payment__head">
        <div>
          <h2 className="support-heading">
            {strings.paymentTitle}{' '}
            <span className="mono">{payment.reference}</span>
          </h2>
          <p className="support-note">{view.explanation}</p>
        </div>
        <PaymentStatusTag status={payment.status} />
      </div>

      <dl className="support-grid">
        <div>
          <dt>{strings.amount}</dt>
          <dd>
            <AmountDisplay
              value={payment.amount ?? '0.00'}
              currency={currency}
            />
          </dd>
        </div>
        <div>
          <dt>{strings.fee}</dt>
          <dd>
            <AmountDisplay value={payment.fee ?? '0.00'} currency={currency} />
          </dd>
        </div>
        {payment.commission && payment.commission !== '0.00' ? (
          <div>
            <dt>{strings.commission}</dt>
            <dd>
              <AmountDisplay value={payment.commission} currency={currency} />
            </dd>
          </div>
        ) : null}
        <div>
          <dt>{strings.total}</dt>
          <dd>
            <AmountDisplay
              value={payment.total ?? '0.00'}
              currency={currency}
              size="lg"
            />
          </dd>
        </div>
        <div>
          <dt>{strings.biller}</dt>
          <dd>
            {payment.biller?.name ??
              payment.biller?.code ??
              strings.unknownValue}
            {payment.service?.name ? ` · ${payment.service.name}` : ''}
          </dd>
        </div>
        {payment.initiatedBy ? (
          <div>
            <dt>{strings.initiatedBy}</dt>
            <dd>{en.pages.paymentDetail.initiator[payment.initiatedBy]}</dd>
          </div>
        ) : null}
        {payment.customerId ? (
          <div>
            <dt>{strings.customer}</dt>
            <dd>
              <ReferenceId value={payment.customerId} />
            </dd>
          </div>
        ) : null}
        {payment.agentId ? (
          <div>
            <dt>{strings.agent}</dt>
            <dd>
              <ReferenceId value={payment.agentId} />
            </dd>
          </div>
        ) : null}
        {payment.agentWalletId ? (
          <div>
            <dt>{strings.agentWallet}</dt>
            <dd>
              <ReferenceId value={payment.agentWalletId} />
            </dd>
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
          <Table
            ariaLabel={strings.ledgerTitle}
            rows={ledger}
            getRowKey={(entry, index) => entry.id ?? `ledger-${index}`}
            columns={[
              {
                key: 'entryType',
                header: 'Entry',
                render: (entry) => (
                  <span className="mono-sm">
                    {entry.entryType ?? strings.unknownValue}
                  </span>
                ),
              },
              {
                key: 'wallet',
                header: 'Wallet & bucket',
                render: (entry) => (
                  <span className="support-row__meta">
                    {entry.walletType ?? strings.unknownValue} ·{' '}
                    {entry.bucket ?? strings.unknownValue}
                  </span>
                ),
              },
              {
                key: 'createdAt',
                header: 'Recorded',
                render: (entry) => (
                  <span className="support-row__meta tabular">
                    {formatPaymentDateTime(entry.createdAt)}
                  </span>
                ),
              },
              {
                key: 'amount',
                header: 'Amount',
                align: 'end',
                numeric: true,
                render: (entry) => (
                  <AmountDisplay
                    value={entry.amount ?? '0.00'}
                    currency={entry.currency ?? currency}
                    signed={entry.direction === 'debit' ? 'debit' : 'credit'}
                  />
                ),
              },
            ]}
          />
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
                    <span className="tabular">
                      {formatPaymentDateTime(notification.createdAt)}
                    </span>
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

      <section aria-labelledby="support-events">
        <h3 className="support-subheading" id="support-events">
          {strings.eventsTitle}
        </h3>
        {events.length === 0 ? (
          <p className="support-note">{strings.eventsEmpty}</p>
        ) : (
          <ul className="support-rows">
            {events.map((event, index) => (
              <li className="support-row" key={event.id ?? index}>
                <span className="support-row__main">
                  <span className="mono-sm">
                    {event.eventType ?? strings.unknownValue}
                  </span>
                  <span className="support-row__meta">
                    {event.attempts !== undefined
                      ? `Attempts: ${event.attempts}`
                      : ''}
                    {event.lastPublishError
                      ? ` · ${event.lastPublishError}`
                      : ''}
                  </span>
                </span>
                <Tag tone={event.status === 'published' ? 'green' : 'yellow'}>
                  {strings.eventStatus[event.status ?? 'pending'] ??
                    strings.unknownValue}
                </Tag>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
