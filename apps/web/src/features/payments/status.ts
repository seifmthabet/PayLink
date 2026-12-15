import type { TagTone } from '../../components/Tag'
import type { Payment } from '../../api/types'
import { en } from '../../i18n/en'

type ApiStatus = NonNullable<Payment['status']>
type CopyKey = keyof typeof en.pages.paymentDetail.status

const COPY_KEY: Record<ApiStatus, CopyKey> = {
  INITIATED: 'initiated',
  FUNDS_HELD: 'fundsHeld',
  SENT_TO_BILLER: 'sentToBiller',
  UNKNOWN: 'unknown',
  COMPLETED: 'completed',
  FAILED: 'failed',
  REFUNDED: 'refunded',
  REJECTED: 'rejected',
}

const TONE: Record<ApiStatus, TagTone> = {
  INITIATED: 'blue',
  FUNDS_HELD: 'blue',
  SENT_TO_BILLER: 'blue',
  UNKNOWN: 'unknown',
  COMPLETED: 'green',
  FAILED: 'red',
  REJECTED: 'red',
  REFUNDED: 'gray',
}

function isApiStatus(value: string | undefined): value is ApiStatus {
  return value !== undefined && value in COPY_KEY
}

/**
 * The single source for how a payment status is presented. FAILED is shown as
 * an error but stays non-final: the money is only back once it is REFUNDED.
 */
export function isFinal(status: string | undefined): boolean {
  return status === 'COMPLETED' || status === 'REJECTED' || status === 'REFUNDED'
}

export interface PaymentStatusView {
  apiStatus: ApiStatus
  label: string
  tone: TagTone
  explanation: string
  final: boolean
}

export function paymentStatusView(
  status: string | undefined,
): PaymentStatusView {
  const apiStatus: ApiStatus = isApiStatus(status) ? status : 'UNKNOWN'
  const copy = en.pages.paymentDetail.status[COPY_KEY[apiStatus]]

  return {
    apiStatus,
    label: copy.label,
    tone: TONE[apiStatus],
    explanation: copy.explanation,
    final: isFinal(apiStatus),
  }
}

const EVENT_COPY: Record<string, keyof typeof en.pages.paymentDetail.events> =
  {
    PAYMENT_CREATED: 'created',
    FUNDS_HELD: 'held',
    BILLER_SENT: 'sent',
    BILLER_CONFIRMED: 'confirmed',
    BILLER_REJECTED: 'rejected',
    BILLER_FAILED: 'failed',
    REFUNDED: 'refunded',
  }

export function historyEventLabel(event: string): string {
  const events = en.pages.paymentDetail.events
  const key = EVENT_COPY[event]
  return key ? events[key] : events.updated
}
