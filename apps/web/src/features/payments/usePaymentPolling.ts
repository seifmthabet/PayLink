import { useCallback, useRef, useState } from 'react'
import type { PaymentDetail } from '../../api/types'
import { en } from '../../i18n/en'
import { usePolling } from '../../lib/poll'
import { isFinal, paymentStatusView } from './status'

export const PAYMENT_POLL_LIMIT_MS = 10 * 60_000

interface RefetchResult {
  data?: PaymentDetail | null
}

interface PaymentPollingOptions {
  status: string | undefined
  refetch: () => Promise<RefetchResult>
  onStatusChange?: (status: string) => void
}

export interface PaymentPollingState {
  lastCheckedAt: number | null
  timedOut: boolean
  announcement: string
}

/**
 * Polls one payment until it reaches a final status, is unmounted, or the
 * ten-minute deadline passes. The first status seen is remembered, so only a
 * real transition announces or refreshes the wallet.
 */
export function usePaymentPolling({
  status,
  refetch,
  onStatusChange,
}: PaymentPollingOptions): PaymentPollingState {
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null)
  const [timedOut, setTimedOut] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const startedAt = useRef<number | null>(null)
  const previousStatus = useRef<string | undefined>(undefined)
  const statusChange = useRef(onStatusChange)
  statusChange.current = onStatusChange

  const poll = useCallback(async () => {
    const now = Date.now()
    if (startedAt.current === null) {
      startedAt.current = now
    }
    if (now - startedAt.current >= PAYMENT_POLL_LIMIT_MS) {
      setTimedOut(true)
      return true
    }

    const result = await refetch()
    const next = result.data?.status
    setLastCheckedAt(Date.now())

    if (!next) {
      return false
    }

    const previous = previousStatus.current
    previousStatus.current = next

    if (previous !== undefined && previous !== next) {
      const copy = en.pages.paymentDetail
      setAnnouncement(copy.statusChanged(paymentStatusView(next).label))
      statusChange.current?.(next)
    }

    return isFinal(next)
  }, [refetch])

  const enabled = Boolean(status) && !isFinal(status) && !timedOut
  usePolling({ enabled, poll })

  return { lastCheckedAt, timedOut, announcement }
}
