import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { DEFAULT_LIMIT, listQueryKey } from '../../lib/pagination'
import { getNotifications } from './api'

export const NOTIFICATIONS_PAGE_SIZE = DEFAULT_LIMIT

export const notificationKeys = {
  all: ['notifications'] as const,
  list: (params: { page: number; limit: number }) =>
    listQueryKey('notifications', params),
}

export function useNotificationsQuery(page: number, limit: number) {
  return useQuery({
    queryKey: notificationKeys.list({ page, limit }),
    queryFn: () => getNotifications(page, limit),
    placeholderData: keepPreviousData,
  })
}
