import { Tag } from '../../components/Tag'
import type { WalletTransaction } from '../../api/types'
import { en } from '../../i18n/en'
import { formatEgp } from '../../lib/money'
import {
  formatTransactionDate,
  signedAmount,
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
    <ul className="txn-list" aria-label={strings.activityLabel}>
      {transactions.map((transaction, index) => {
        const direction = transactionDirection(transaction.type)
        const tag = statusTag(transaction.status)
        const amount = transaction.amount ?? '0.00'
        const title =
          transaction.description?.trim() || typeLabel(transaction.type)
        const date = formatTransactionDate(transaction.createdAt)

        return (
          <li
            className="txn"
            key={transaction.id ?? `${transaction.reference}-${index}`}
          >
            <div className="txn__text">
              <p className="txn__title">{title}</p>
              <p className="txn__meta">
                {date ? (
                  <time dateTime={transaction.createdAt}>{date}</time>
                ) : null}
                {date && transaction.reference ? (
                  <span aria-hidden="true"> · </span>
                ) : null}
                {transaction.reference ? (
                  <span>{transaction.reference}</span>
                ) : null}
              </p>
            </div>

            {tag ? <Tag tone={tag.tone}>{tag.label}</Tag> : null}

            <p className={`txn__amount txn__amount--${direction}`}>
              <span aria-hidden="true" className="money">
                {`${signedAmount(transaction.type, amount)} ${en.common.currency}`}
              </span>
              <span className="sr-only">
                {`${direction === 'debit' ? strings.debit : strings.credit} ${formatEgp(amount)}`}
              </span>
            </p>
          </li>
        )
      })}
    </ul>
  )
}
