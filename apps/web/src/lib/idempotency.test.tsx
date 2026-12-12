import { describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import { act } from 'react'
import { useIdempotencyKey } from './idempotency'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

describe('useIdempotencyKey', () => {
  it('keeps one key across re-renders so retries replay the same request', () => {
    const { result, rerender } = renderHook(() => useIdempotencyKey())
    const first = result.current.key

    rerender()
    rerender()

    expect(result.current.key).toBe(first)
    expect(first).toMatch(UUID_PATTERN)
  })

  it('gives a new key after regenerate (a new intent, not a retry)', () => {
    const { result } = renderHook(() => useIdempotencyKey())
    const first = result.current.key

    act(() => result.current.regenerate())

    expect(result.current.key).not.toBe(first)
    expect(result.current.key).toMatch(UUID_PATTERN)
  })

  it('does not share keys between two forms', () => {
    const first = renderHook(() => useIdempotencyKey())
    const second = renderHook(() => useIdempotencyKey())

    expect(first.result.current.key).not.toBe(second.result.current.key)
  })
})
