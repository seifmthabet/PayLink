import { Link } from 'react-router-dom'
import { Card } from '../../components/Card'
import { AmountDisplay } from '../../components/Financial'
import { ChevronRightIcon } from '../../components/Icons'
import { paymentFailureMessage } from '../../api/errors'
import type { Payment } from '../../api/types'
import { en } from '../../i18n/en'
import { formatMoney } from '../../lib/money'
import { formatPaymentDate, humanizeCode } from './format'
import { PaymentStatusTag } from './PaymentStatusTag'

const strings = en.pages.payments

interface PaymentListProps {
  payments: Payment[]
  billerNames: Record<string, string>
  showCommission?: boolean
}

export function PaymentList({
  payments,
  billerNames,
  showCommission = false,
}: PaymentListProps) {
  return (
    <Card padding="sm" className="payment-list-card">
      <ul className="payment-list" aria-label={strings.listLabel}>
        {payments.map((payment) => {
          const biller =
            billerNames[payment.billerCode ?? ''] ??
            payment.billerCode ??
            en.pages.paymentDetail.biller
          const service = humanizeCode(payment.serviceCode)
          const amount = payment.total ?? payment.amount ?? '0.00'
          const commissionText =
            showCommission && payment.commission && payment.commission !== '0.00'
              ? `${strings.commissionLabel}: ${payment.currency ?? en.common.currency} ${formatMoney(payment.commission)}`
              : ''
          const failure =
            payment.status === 'FAILED' ||
            payment.status === 'REJECTED' ||
            payment.status === 'REFUNDED'
              ? payment.failureReason ||
                paymentFailureMessage(payment.failureCode) ||
                ''
              : ''

          return (
            <li
              className="payment-list__item"
              key={payment.id ?? payment.reference}
            >
              <Link
                className="payment-list__link"
                to={`/payments/${encodeURIComponent(payment.reference ?? '')}`}
              >
                <span className="payment-list__text">
                  <span className="payment-list__title">
                    {biller}
                    {service ? ` · ${service}` : ''}
                  </span>
                  <span className="payment-list__meta">
                    <span className="mono-sm">
                      {payment.reference ?? ''}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular">
                      {formatPaymentDate(payment.createdAt)}
                    </span>
                    {commissionText ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular">{commissionText}</span>
                      </>
                    ) : null}
                  </span>
                  {failure ? (
                    <span className="payment-list__failure">{failure}</span>
                  ) : null}
                </span>
                <span className="payment-list__side">
                  <span className="payment-list__amount">
                    <AmountDisplay
                      value={amount}
                      currency={payment.currency ?? undefined}
                    />
                  </span>
                  <PaymentStatusTag status={payment.status} />
                </span>
                <span className="payment-list__chevron" aria-hidden="true">
                  <ChevronRightIcon size={16} />
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
