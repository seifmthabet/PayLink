import { QueryClient } from '@tanstack/react-query'
import { AppError } from './errors'

function shouldRetry(failureCount: number, error: Error): boolean {
  if (error instanceof AppError && error.status >= 400 && error.status < 500) {
    return false
  }
  return failureCount < 1
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetry,
        refetchOnWindowFocus: false,
        staleTime: 30_000,
      },
      mutations: {
        retry: false,
      },
    },
  })
}
