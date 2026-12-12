import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { en } from '../../i18n/en'
import { PAYMENT_POLL_LIMIT_MS, usePaymentPolling } from './usePaymentPolling'

function detail(status: string) {
  return {
    data: {
      reference: 'PL-2026-00000043',
      status,
    },
  }
}

async function flush() {
  await act(async () => {
    await Promise.resolve()
  })
}

async function elapse(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('usePaymentPolling', () => {
  it('checks immediately and backs off 2s, 4s, 8s then 15s', async () => {
    const refetch = vi.fn().mockResolvedValue(detail('SENT_TO_BILLER'))
    renderHook(() =>
      usePaymentPolling({ status: 'SENT_TO_BILLER', refetch }),
    )

    await flush()
    expect(refetch).toHaveBeenCalledTimes(1)

    await elapse(2_000)
    expect(refetch).toHaveBeenCalledTimes(2)

    await elapse(4_000)
    expect(refetch).toHaveBeenCalledTimes(3)

    await elapse(8_000)
    expect(refetch).toHaveBeenCalledTimes(4)

    await elapse(15_000)
    expect(refetch).toHaveBeenCalledTimes(5)

    await elapse(15_000)
    expect(refetch).toHaveBeenCalledTimes(6)
  })

  it('stops on a final status', async () => {
    const refetch = vi
      .fn()
      .mockResolvedValueOnce(detail('SENT_TO_BILLER'))
      .mockResolvedValue(detail('COMPLETED'))

    const { result } = renderHook(() =>
      usePaymentPolling({ status: 'SENT_TO_BILLER', refetch }),
    )

    await flush()
    await elapse(2_000)
    expect(refetch).toHaveBeenCalledTimes(2)
    expect(result.current.lastCheckedAt).not.toBeNull()

    await elapse(60_000)
    expect(refetch).toHaveBeenCalledTimes(2)
  })

  it('clears its timer on unmount', async () => {
    const refetch = vi.fn().mockResolvedValue(detail('SENT_TO_BILLER'))
    const { unmount } = renderHook(() =>
      usePaymentPolling({ status: 'SENT_TO_BILLER', refetch }),
    )

    await flush()
    expect(vi.getTimerCount()).toBe(1)

    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops at the ten-minute limit without another request', async () => {
    const refetch = vi.fn().mockResolvedValue(detail('SENT_TO_BILLER'))
    const { result } = renderHook(() =>
      usePaymentPolling({ status: 'SENT_TO_BILLER', refetch }),
    )

    await flush()

    for (let step = 0; step < 80 && !result.current.timedOut; step += 1) {
      await elapse(15_000)
    }

    expect(result.current.timedOut).toBe(true)
    const calls = refetch.mock.calls.length
    expect(calls).toBeGreaterThan(1)

    await elapse(PAYMENT_POLL_LIMIT_MS)
    expect(refetch).toHaveBeenCalledTimes(calls)
  })

  it('announces and reports a status change only when it really changes', async () => {
    const onStatusChange = vi.fn()
    const refetch = vi
      .fn()
      .mockResolvedValueOnce(detail('SENT_TO_BILLER'))
      .mockResolvedValueOnce(detail('COMPLETED'))

    const { result } = renderHook(() =>
      usePaymentPolling({
        status: 'SENT_TO_BILLER',
        refetch,
        onStatusChange,
      }),
    )

    await flush()
    expect(onStatusChange).not.toHaveBeenCalled()

    await elapse(2_000)

    expect(onStatusChange).toHaveBeenCalledWith('COMPLETED')
    expect(result.current.announcement).toBe(
      en.pages.paymentDetail.statusChanged(
        en.pages.paymentDetail.status.completed.label,
      ),
    )
  })

  it('does not poll a payment that is already final', async () => {
    const refetch = vi.fn().mockResolvedValue(detail('COMPLETED'))
    renderHook(() => usePaymentPolling({ status: 'COMPLETED', refetch }))

    await flush()
    await elapse(60_000)

    expect(refetch).not.toHaveBeenCalled()
  })
})
