import { useCallback, useState } from 'react'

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
