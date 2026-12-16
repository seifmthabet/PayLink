import { apiClient } from '../../api/client'
import { callApi } from '../../api/errors'
import type { Notification, NotificationPage } from '../../api/types'
import { clampLimit, clampPage } from '../../lib/pagination'

export type NotificationChannel = NonNullable<Notification['type']>
export type NotificationStatus = NonNullable<Notification['status']>

export function getNotifications(
  page: number,
  limit: number,
): Promise<NotificationPage> {
  return callApi<NotificationPage>(() =>
    apiClient.GET('/v1/notifications', {
      params: {
        query: {
          page: clampPage(page),
          limit: clampLimit(limit),
        },
      },
    }),
  )
}

export type { Notification, NotificationPage }
