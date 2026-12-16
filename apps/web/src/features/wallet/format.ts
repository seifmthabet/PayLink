import type { WalletTransaction } from '../../api/types'
import type { TagTone } from '../../components/Tag'
import { en } from '../../i18n/en'
import { formatMoney, isValidAmount } from '../../lib/money'

const strings = en.pages.wallet

const STATUS_LABELS: Record<string, string> = strings.status

const settledStatuses = new Set(['completed'])

const TYPE_LABELS: Record<string, string> = strings.type

export type TransactionDirection = 'credit' | 'debit'

/**
 * Use the contract's explicit `direction` field (`credit` | `debit`); fall back
 * to type inference only if an entry omits `direction`.
 */
export function transactionDirection(
  direction: WalletTransaction['direction'] | undefined,
  type?: string | undefined,
): TransactionDirection {
  if (direction === 'debit' || direction === 'credit') {
    return direction
  }
  return type === 'payment' ? 'debit' : 'credit'
}

export function signedAmount(
  directionOrType: string | undefined,
  amount: string,
): string {
  const formatted = formatMoney(amount)
  if (!isValidAmount(amount)) {
    return formatted
  }
  const resolved =
    directionOrType === 'debit' || directionOrType === 'credit'
      ? directionOrType
      : transactionDirection(undefined, directionOrType)
  return `${resolved === 'debit' ? '-' : '+'}${formatted}`
}

export function typeLabel(type: string | undefined): string {
  if (!type) return strings.type.other
  return TYPE_LABELS[type] ?? strings.type.other
}

export interface StatusTag {
  label: string
  tone: TagTone
}

/**
 * Settled entries need no badge. Pending, processing and failed entries do,
 * and an unknown status falls back to a neutral badge with the raw value.
 */
export function statusTag(status: string | undefined): StatusTag | null {
  if (!status || settledStatuses.has(status)) {
    return null
  }

  const tone: TagTone =
    status === 'failed'
      ? 'red'
      : status === 'pending'
        ? 'yellow'
        : status === 'processing'
          ? 'blue'
          : 'gray'

  return { label: STATUS_LABELS[status] ?? status, tone }
}

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

export function formatTransactionDate(value: string | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return dateFormatter.format(date)
}
