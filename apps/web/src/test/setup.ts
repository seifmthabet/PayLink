import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import { resetMockDb } from '../mocks/db'
import { clearToken } from '../features/auth/session'
import { server } from './server'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' })
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  server.resetHandlers()
  resetMockDb()
  clearToken()
  sessionStorage.clear()
})

afterAll(() => {
  server.close()
})
