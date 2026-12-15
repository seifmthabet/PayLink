import type { PaymentDetail } from '../../api/types'
import { en } from '../../i18n/en'
import { formatPaymentDateTime } from './format'
import { PaymentStatusTag } from './PaymentStatusTag'
import { historyEventLabel } from './status'

const strings = en.pages.paymentDetail

type History = NonNullable<PaymentDetail['history']>

interface PaymentTimelineProps {
  history: History
}

export function PaymentTimeline({ history }: PaymentTimelineProps) {
  if (history.length === 0) {
    return <p className="payment-timeline__empty">{strings.historyEmpty}</p>
  }

  return (
    <ol className="payment-timeline">
      {history.map((entry, index) => (
        <li
          className="payment-timeline__item"
          key={entry.id ?? `${entry.event}-${index}`}
        >
          <span className="payment-timeline__marker" aria-hidden="true" />
          <div className="payment-timeline__body">
            <p className="payment-timeline__event">
              {historyEventLabel(entry.event)}
            </p>
            <div className="payment-timeline__meta">
              <PaymentStatusTag status={entry.toStatus} />
              <time className="tabular" dateTime={entry.occurredAt}>
                {formatPaymentDateTime(entry.occurredAt)}
              </time>
            </div>
          </div>
        </li>
      ))}
    </ol>
  )
}
