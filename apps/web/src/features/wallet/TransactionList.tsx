import { Link } from 'react-router-dom'
import { Card } from '../../components/Card'
import { AmountDisplay } from '../../components/Financial'
import { ArrowDownLeftIcon, ArrowUpRightIcon } from '../../components/Icons'
import { Tag } from '../../components/Tag'
import type { WalletTransaction } from '../../api/types'
import { en } from '../../i18n/en'
import { formatMoney } from '../../lib/money'
import {
  formatTransactionDate,
  statusTag,
  transactionDirection,
  typeLabel,
} from './format'

const strings = en.pages.wallet

interface TransactionListProps {
  transactions: WalletTransaction[]
}

export function TransactionList({ transactions }: TransactionListProps) {
  return (
    <Card padding="sm" className="txn-card">
      <ul className="txn-list" aria-label={strings.activityLabel}>
        {transactions.map((transaction, index) => {
          const direction = transactionDirection(
            transaction.direction,
            transaction.type,
          )
          const tag = statusTag(transaction.status)
          const amount = transaction.amount ?? '0.00'
          const currency = transaction.currency ?? en.common.currency
          const title =
            transaction.description?.trim() || typeLabel(transaction.type)
          const date = formatTransactionDate(transaction.createdAt)
          const paymentRef = transaction.paymentReference?.trim()

          return (
            <li
              className="txn"
              key={transaction.id ?? `${transaction.reference}-${index}`}
            >
              <span
                className={`txn__direction txn__direction--${direction}`}
                aria-hidden="true"
              >
                {direction === 'credit' ? (
                  <ArrowDownLeftIcon size={16} />
                ) : (
                  <ArrowUpRightIcon size={16} />
                )}
              </span>

              <div className="txn__text">
                <p className="txn__title">{title}</p>
                <p className="txn__meta">
                  {date ? (
                    <time className="tabular" dateTime={transaction.createdAt}>
                      {date}
                    </time>
                  ) : null}
                  {date && transaction.reference ? (
                    <span aria-hidden="true"> · </span>
                  ) : null}
                  {transaction.reference ? (
                    paymentRef && paymentRef === transaction.reference ? (
                      <Link
                        className="txn__link mono-sm"
                        to={`/payments/${encodeURIComponent(paymentRef)}`}
                      >
                        {transaction.reference}
                      </Link>
                    ) : (
                      <span className="mono-sm">{transaction.reference}</span>
                    )
                  ) : null}
                  {paymentRef && paymentRef !== transaction.reference ? (
                    <>
                      <span aria-hidden="true"> · </span>
                      <Link
                        className="txn__link mono-sm"
                        to={`/payments/${encodeURIComponent(paymentRef)}`}
                      >
                        {strings.viewPayment(paymentRef)}
                      </Link>
                    </>
                  ) : null}
                </p>
              </div>

              <div className="txn__right">
                {tag ? <Tag tone={tag.tone}>{tag.label}</Tag> : null}

                <p className="txn__amount">
                  <span aria-hidden="true">
                    <AmountDisplay
                      value={amount}
                      currency={currency}
                      signed={direction}
                    />
                  </span>
                  <span className="sr-only">
                    {`${direction === 'debit' ? strings.debit : strings.credit} ${currency} ${formatMoney(amount)}`}
                  </span>
                </p>
              </div>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
