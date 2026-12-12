import type { BillerService } from '../../api/types'
import { formatEgp } from '../../lib/money'

export function formatServiceRange(
  service: BillerService,
): string | undefined {
  if (!service.minAmount || !service.maxAmount) {
    return undefined
  }
  return `${formatEgp(service.minAmount)} – ${formatEgp(service.maxAmount)}`
}

export function formatExpiry(value: string | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}
