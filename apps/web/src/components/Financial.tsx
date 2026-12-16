import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button } from './Button'
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  CheckIcon,
  CopyIcon,
  InfoCircleIcon,
  UnknownCircleIcon,
  XCircleIcon,
} from './Icons'
import { formatEgp, formatMoney } from '../lib/money'
import './Financial.css'

interface AmountDisplayProps {
  value: string
  currency?: string
  size?: 'sm' | 'md' | 'lg' | 'display'
  signed?: 'credit' | 'debit'
}

export function AmountDisplay({
  value,
  currency,
  size = 'md',
  signed,
}: AmountDisplayProps) {
  const formatted = currency
    ? `${currency} ${formatMoney(value)}`
    : formatEgp(value)
  const display =
    signed === 'credit'
      ? `+${formatted}`
      : signed === 'debit'
        ? `-${formatted}`
        : formatted

  return (
    <span
      className={[
        'amount-display',
        `amount-display--${size}`,
        signed ? `amount-display--${signed}` : '',
        'money',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {display}
    </span>
  )
}

interface ReferenceIdProps {
  value: string
  copyable?: boolean
  copyLabel?: string
  copiedLabel?: string
}

export function ReferenceId({
  value,
  copyable = false,
  copyLabel = 'Copy',
  copiedLabel = 'Copied',
}: ReferenceIdProps) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(value)
    } catch {
      // Clipboard access can be denied in restricted environments.
    }
    setCopied(true)
  }

  return (
    <span className="reference-id">
      <code className="reference-id__code mono">{value}</code>
      {copyable ? (
        <Button
          variant="ghost"
          size="sm"
          icon={copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
          onClick={() => void handleCopy()}
        >
          {copied ? copiedLabel : copyLabel}
        </Button>
      ) : null}
    </span>
  )
}

export type BannerTone = 'success' | 'error' | 'warning' | 'unknown' | 'info'

interface StatusBannerProps {
  tone: BannerTone
  title: string
  description?: string
  role?: 'status' | 'alert'
  children?: ReactNode
}

function bannerIcon(tone: BannerTone): ReactNode {
  switch (tone) {
    case 'success':
      return <CheckCircleIcon size={20} />
    case 'error':
      return <XCircleIcon size={20} />
    case 'warning':
      return <AlertTriangleIcon size={20} />
    case 'unknown':
      return <UnknownCircleIcon size={20} />
    case 'info':
    default:
      return <InfoCircleIcon size={20} />
  }
}

export function StatusBanner({
  tone,
  title,
  description,
  role = 'status',
  children,
}: StatusBannerProps) {
  return (
    <div className={`status-banner status-banner--${tone}`} role={role}>
      <span className="status-banner__icon" aria-hidden="true">
        {bannerIcon(tone)}
      </span>
      <div className="status-banner__body">
        <p className="status-banner__title">{title}</p>
        {description ? (
          <p className="status-banner__description">{description}</p>
        ) : null}
        {children}
      </div>
    </div>
  )
}
