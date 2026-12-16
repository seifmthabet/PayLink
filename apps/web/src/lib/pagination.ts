import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { PaginationMeta } from '../api/types'

export const DEFAULT_PAGE = 1
export const DEFAULT_LIMIT = 20
export const MAX_LIMIT = 100

export function clampPage(value: unknown): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number.parseInt(value, 10)
        : Number.NaN

  if (!Number.isFinite(parsed) || parsed < DEFAULT_PAGE) {
    return DEFAULT_PAGE
  }
  return Math.floor(parsed)
}

export function clampLimit(
  value: unknown,
  fallback = DEFAULT_LIMIT,
): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number.parseInt(value, 10)
        : Number.NaN

  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback
  }
  return Math.min(MAX_LIMIT, Math.floor(parsed))
}

/** Shared `getNextPageParam` helper for TanStack `useInfiniteQuery`. */
export function nextPageFromMeta(
  pagination: PaginationMeta | null | undefined,
): number | undefined {
  if (!pagination?.page || !pagination.totalPages) {
    return undefined
  }
  return pagination.page < pagination.totalPages
    ? pagination.page + 1
    : undefined
}

export interface PaginationRange {
  start: number
  end: number
  total: number
  page: number
  totalPages: number
}

export function paginationRange(
  pagination: PaginationMeta | null | undefined,
): PaginationRange | null {
  const total = pagination?.totalItems ?? 0
  if (total <= 0) {
    return null
  }

  const page = clampPage(pagination?.page)
  const limit = clampLimit(pagination?.limit)
  const totalPages = Math.max(1, pagination?.totalPages ?? Math.ceil(total / limit))
  const start = (page - 1) * limit + 1
  const end = Math.min(total, page * limit)

  if (start > total) {
    return null
  }

  return { start, end, total, page, totalPages }
}

/** Shared query-key builder for paginated and filtered list endpoints. */
export function listQueryKey(
  scope: string,
  params: Record<string, string | number | undefined>,
) {
  const normalized = Object.fromEntries(
    Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== '')
      .sort(([a], [b]) => a.localeCompare(b)),
  )
  return [scope, 'list', normalized] as const
}

export interface UseUrlPaginationOptions {
  defaultLimit?: number
}

/**
 * Syncs `page`, `limit`, and string filters with URL search params so browser
 * back/forward and shareable links work across paginated tables.
 */
export function useUrlPagination(options?: UseUrlPaginationOptions) {
  const defaultLimit = clampLimit(options?.defaultLimit ?? DEFAULT_LIMIT)
  const [searchParams, setSearchParams] = useSearchParams()

  const page = clampPage(searchParams.get('page'))
  const limit = clampLimit(searchParams.get('limit'), defaultLimit)

  const setPage = useCallback(
    (nextPage: number) => {
      const clamped = clampPage(nextPage)
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev)
        if (clamped === DEFAULT_PAGE) {
          next.delete('page')
        } else {
          next.set('page', String(clamped))
        }
        return next
      })
    },
    [setSearchParams],
  )

  const setLimit = useCallback(
    (nextLimit: number) => {
      const clamped = clampLimit(nextLimit, defaultLimit)
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev)
        next.delete('page')
        if (clamped === defaultLimit) {
          next.delete('limit')
        } else {
          next.set('limit', String(clamped))
        }
        return next
      })
    },
    [defaultLimit, setSearchParams],
  )

  const setFilters = useCallback(
    (updates: Record<string, string | undefined>) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev)
        next.delete('page')
        for (const [key, value] of Object.entries(updates)) {
          const trimmed = value?.trim()
          if (!trimmed) {
            next.delete(key)
          } else {
            next.set(key, trimmed)
          }
        }
        return next
      })
    },
    [setSearchParams],
  )

  const getFilter = useCallback(
    (key: string): string => searchParams.get(key) ?? '',
    [searchParams],
  )

  return useMemo(
    () => ({
      page,
      limit,
      setPage,
      setLimit,
      setFilters,
      getFilter,
    }),
    [page, limit, setPage, setLimit, setFilters, getFilter],
  )
}
