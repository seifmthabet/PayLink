import { describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import { act } from 'react'
import { useIdempotencyKey, useIntentKey } from './idempotency'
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

describe('useIntentKey', () => {
  it('keeps the key while the intent fingerprint is unchanged', () => {
    const { result, rerender } = renderHook(
      ({ fingerprint }: { fingerprint: string | null }) =>
        useIntentKey(fingerprint),
      { initialProps: { fingerprint: 'service|meter=1|180.00|inquiry-1' } },
    )
    const first = result.current

    rerender({ fingerprint: 'service|meter=1|180.00|inquiry-1' })
    rerender({ fingerprint: 'service|meter=1|180.00|inquiry-1' })

    expect(result.current).toBe(first)
    expect(first).toMatch(UUID_PATTERN)
  })

  it('creates a new key when the amount or inquiry changes', () => {
    const { result, rerender } = renderHook(
      ({ fingerprint }: { fingerprint: string | null }) =>
        useIntentKey(fingerprint),
      { initialProps: { fingerprint: 'service|meter=1|180.00|inquiry-1' } },
    )
    const first = result.current

    rerender({ fingerprint: 'service|meter=1|190.00|inquiry-1' })

    expect(result.current).not.toBe(first)
  })

  it('has no key before the review fingerprint exists', () => {
    const { result } = renderHook(() => useIntentKey(null))

    expect(result.current).toBeNull()
  })
})
