import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextDelay, usePolling } from './poll'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

async function elapse(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function flush() {
  await act(async () => {
    await Promise.resolve()
  })
}

describe('nextDelay', () => {
  it('backs off 2s, 4s, 8s then stays at 15s', () => {
    expect(nextDelay(0)).toBe(2_000)
    expect(nextDelay(1)).toBe(4_000)
    expect(nextDelay(2)).toBe(8_000)
    expect(nextDelay(3)).toBe(15_000)
    expect(nextDelay(4)).toBe(15_000)
    expect(nextDelay(99)).toBe(15_000)
  })

  it('treats an invalid attempt as the first one', () => {
    expect(nextDelay(-1)).toBe(2_000)
    expect(nextDelay(Number.NaN)).toBe(2_000)
  })
})

describe('usePolling', () => {
  it('checks immediately, then backs off', async () => {
    const poll = vi.fn().mockResolvedValue(false)
    const { result } = renderHook(() =>
      usePolling({ enabled: true, poll }),
    )

    await flush()
    expect(poll).toHaveBeenCalledTimes(1)

    await elapse(2_000)
    expect(poll).toHaveBeenCalledTimes(2)

    await elapse(4_000)
    expect(poll).toHaveBeenCalledTimes(3)

    await elapse(8_000)
    expect(poll).toHaveBeenCalledTimes(4)

    await elapse(15_000)
    expect(poll).toHaveBeenCalledTimes(5)

    act(() => result.current.stop())
  })

  it('stops when the poll reports it is finished', async () => {
    const poll = vi.fn().mockResolvedValue(true)
    renderHook(() => usePolling({ enabled: true, poll }))

    await flush()
    expect(poll).toHaveBeenCalledTimes(1)

    await elapse(60_000)
    expect(poll).toHaveBeenCalledTimes(1)
  })

  it('stops on demand', async () => {
    const poll = vi.fn().mockResolvedValue(false)
    const { result } = renderHook(() =>
      usePolling({ enabled: true, poll }),
    )

    await flush()
    act(() => result.current.stop())
    await elapse(60_000)

    expect(poll).toHaveBeenCalledTimes(1)
  })

  it('keeps polling after a failed check and reports the error', async () => {
    const failure = new Error('offline')
    const poll = vi
      .fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValue(false)
    const onError = vi.fn()
    const { result } = renderHook(() =>
      usePolling({ enabled: true, poll, onError }),
    )

    await flush()
    expect(onError).toHaveBeenCalledWith(failure)

    await elapse(2_000)
    expect(poll).toHaveBeenCalledTimes(2)

    act(() => result.current.stop())
  })

  it('does nothing while disabled and cleans up on unmount', async () => {
    const poll = vi.fn().mockResolvedValue(false)
    const disabled = renderHook(() =>
      usePolling({ enabled: false, poll }),
    )
    await elapse(10_000)
    expect(poll).not.toHaveBeenCalled()
    disabled.unmount()

    const { unmount } = renderHook(() =>
      usePolling({ enabled: true, poll }),
    )
    await flush()
    expect(poll).toHaveBeenCalledTimes(1)

    unmount()
    await elapse(60_000)
    expect(poll).toHaveBeenCalledTimes(1)
  })
})
