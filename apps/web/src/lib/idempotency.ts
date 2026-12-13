import { useCallback, useMemo, useState } from 'react'

function createKey(): string {
  return crypto.randomUUID()
}

export interface IdempotencyKey {
  /** Stable header value for one user intent; retries must reuse it. */
  key: string
  /** Call after a success so the next top-up is a new intent. */
  regenerate: () => void
}

/**
 * One key per open form. A failed request keeps its key, so pressing submit
 * again replays the same operation instead of charging twice.
 */
export function useIdempotencyKey(): IdempotencyKey {
  const [key, setKey] = useState(createKey)
  const regenerate = useCallback(() => setKey(createKey()), [])

  return { key, regenerate }
}

/**
 * One key per review fingerprint. Created during render when the fingerprint
 * first exists (never in a click handler) and replaced only when the
 * fingerprint changes, so double clicks and retries reuse it.
 */
export function useIntentKey(fingerprint: string | null): string | null {
  return useMemo(() => (fingerprint ? createKey() : null), [fingerprint])
}
