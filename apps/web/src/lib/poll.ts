import { useCallback, useEffect, useRef } from 'react'

export const POLL_DELAYS_MS = [2_000, 4_000, 8_000, 15_000] as const
export const MAX_POLL_DELAY_MS = POLL_DELAYS_MS[POLL_DELAYS_MS.length - 1]

/** Delay before the next check: 2s, 4s, 8s, then 15s forever. */
export function nextDelay(attempt: number): number {
  if (!Number.isFinite(attempt) || attempt <= 0) {
    return POLL_DELAYS_MS[0]
  }
  const index = Math.min(Math.floor(attempt), POLL_DELAYS_MS.length - 1)
  return POLL_DELAYS_MS[index]
}

export interface PollingOptions {
  enabled: boolean
  /** Resolve true when polling should stop (the awaited state is reached). */
  poll: () => Promise<boolean>
  onError?: (error: unknown) => void
  delay?: (attempt: number) => number
}

/**
 * Runs `poll` immediately and then on a back-off while `enabled`. Errors are
 * reported but do not stop the loop: a flaky network should not strand a
 * payment confirmation. Repeat until the check returns true, the component
 * unmounts, `enabled` goes false, or `stop()` is called.
 */
export function usePolling({
  enabled,
  poll,
  onError,
  delay = nextDelay,
}: PollingOptions): { stop: () => void } {
  const latest = useRef({ poll, onError, delay })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const attempt = useRef(0)
  const active = useRef(false)

  useEffect(() => {
    latest.current = { poll, onError, delay }
  })

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
  }, [])

  const stop = useCallback(() => {
    active.current = false
    clearTimer()
  }, [clearTimer])

  useEffect(() => {
    if (!enabled) {
      stop()
      attempt.current = 0
      return
    }

    active.current = true
    attempt.current = 0

    const run = async () => {
      if (!active.current) {
        return
      }

      let finished = false
      try {
        finished = await latest.current.poll()
      } catch (error) {
        latest.current.onError?.(error)
      }

      if (!active.current) {
        return
      }
      if (finished) {
        active.current = false
        return
      }

      const wait = latest.current.delay(attempt.current)
      attempt.current += 1
      timer.current = setTimeout(() => {
        void run()
      }, wait)
    }

    void run()

    return () => {
      active.current = false
      clearTimer()
    }
  }, [enabled, stop, clearTimer])

  return { stop }
}
