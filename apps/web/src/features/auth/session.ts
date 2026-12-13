const TOKEN_KEY = 'paylink.accessToken'

let token: string | null = readStoredToken()

type UnauthorizedListener = () => void

const unauthorizedListeners = new Set<UnauthorizedListener>()

function readStoredToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

function persist(next: string | null): void {
  try {
    if (next === null) {
      sessionStorage.removeItem(TOKEN_KEY)
    } else {
      sessionStorage.setItem(TOKEN_KEY, next)
    }
  } catch {
    // Storage can be unavailable (private mode, disabled cookies). The in-memory
    // token still keeps the current tab signed in.
  }
}

export function getToken(): string | null {
  return token
}

export function saveToken(next: string): void {
  token = next
  persist(next)
}

export function clearToken(): void {
  token = null
  persist(null)
}

export function subscribeToUnauthorized(
  listener: UnauthorizedListener,
): () => void {
  unauthorizedListeners.add(listener)
  return () => {
    unauthorizedListeners.delete(listener)
  }
}

/**
 * Called by the API client when a request that carried a token comes back 401.
 * The token is dropped immediately, even if no provider listener is mounted.
 *
 * A late response from a request sent with an older token must not end a newer
 * session, so the failing token is compared before anything is cleared.
 */
export function notifyUnauthorized(failedToken: string | null): void {
  if (failedToken === null || failedToken !== token) {
    return
  }
  clearToken()
  for (const listener of unauthorizedListeners) {
    listener()
  }
}
