import { Link } from 'react-router-dom'
import type { Payment } from '../../api/types'
import { en } from '../../i18n/en'
import { formatEgp } from '../../lib/money'
import { formatPaymentDate, humanizeCode } from './format'
import { PaymentStatusTag } from './PaymentStatusTag'

const strings = en.pages.payments

interface PaymentListProps {
  payments: Payment[]
  billerNames: Record<string, string>
}

export function PaymentList({ payments, billerNames }: PaymentListProps) {
  return (
    <ul className="payment-list" aria-label={strings.listLabel}>
      {payments.map((payment) => {
        const biller =
          billerNames[payment.billerCode ?? ''] ??
          payment.billerCode ??
          en.pages.paymentDetail.biller
        const service = humanizeCode(payment.serviceCode)
        const amount = payment.total ?? payment.amount ?? '0.00'

        return (
          <li className="payment-list__item" key={payment.id ?? payment.reference}>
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
                  <span className="money">
                    {payment.reference ?? ''}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatPaymentDate(payment.createdAt)}</span>
                </span>
              </span>
              <span className="payment-list__side">
                <span className="payment-list__amount money">
                  {formatEgp(amount)}
                </span>
                <PaymentStatusTag status={payment.status} />
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
