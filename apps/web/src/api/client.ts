import createClient from 'openapi-fetch'
import type { paths } from './schema'
import { getToken, notifyUnauthorized } from '../features/auth/session'

const configuredBaseUrl =
  import.meta.env.VITE_API_URL ??
  (import.meta.env.PROD ? '' : 'http://localhost:3000')

export const API_BASE_URL = configuredBaseUrl.trim().replace(/\/+$/, '')

const REQUEST_TIMEOUT_MS = 15_000

function createRequestId(): string {
  return crypto.randomUUID()
}

/**
 * Adds a timeout without dropping a caller-provided abort signal. The timeout
 * is what lets the UI tell "slow" apart from "failed" in errors.ts.
 */
async function fetchWithTimeout(request: Request): Promise<Response> {
  const controller = new AbortController()
  const timeout = setTimeout(() => {
    controller.abort(
      new DOMException('The request timed out', 'TimeoutError'),
    )
  }, REQUEST_TIMEOUT_MS)

  const externalSignal = request.signal
  const abortFromCaller = () => controller.abort(externalSignal.reason)

  if (externalSignal.aborted) {
    abortFromCaller()
  } else {
    externalSignal.addEventListener('abort', abortFromCaller, { once: true })
  }

  try {
    return await fetch(new Request(request, { signal: controller.signal }))
  } finally {
    clearTimeout(timeout)
    externalSignal.removeEventListener('abort', abortFromCaller)
  }
}

export const apiClient = createClient<paths>({
  baseUrl: API_BASE_URL,
  fetch: fetchWithTimeout,
})

apiClient.use({
  onRequest({ request }) {
    request.headers.set('X-Request-Id', createRequestId())

    const token = getToken()
    if (token) {
      request.headers.set('Authorization', `Bearer ${token}`)
    }

    return request
  },
  onResponse({ request, response }) {
    if (response.status === 401 && request.headers.has('Authorization')) {
      const header = request.headers.get('Authorization') ?? ''
      const failedToken = header.startsWith('Bearer ')
        ? header.slice('Bearer '.length)
        : null
      notifyUnauthorized(failedToken)
    }
    return response
  },
})
