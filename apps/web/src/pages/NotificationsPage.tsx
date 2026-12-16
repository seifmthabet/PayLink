import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { NotificationsIcon } from '../components/Icons'
import { PageTitle } from '../components/PageTitle'
import { PagePagination } from '../components/Pagination'
import { SkeletonCard } from '../components/Skeleton'
import { Table } from '../components/Table'
import type { TableColumn } from '../components/Table'
import { Tag } from '../components/Tag'
import { requestIdOf, userMessage } from '../api/errors'
import { en } from '../i18n/en'
import { useUrlPagination } from '../lib/pagination'
import { formatPaymentDateTime } from '../features/payments/format'
import type { Notification } from '../features/notifications/api'
import { useNotificationsQuery } from '../features/notifications/queries'
import {
  notificationChannelLabel,
  notificationStatusView,
} from '../features/notifications/status'
import '../features/notifications/notifications.css'

const strings = en.pages.notifications

export function NotificationsPage() {
  const { page, limit, setPage } = useUrlPagination()
  const notificationsQuery = useNotificationsQuery(page, limit)
  const notifications = notificationsQuery.data?.data ?? []
  const pagination = notificationsQuery.data?.pagination

  const columns: TableColumn<Notification>[] = [
    {
      key: 'message',
      header: strings.columns.message,
      render: (row) => (
        <div>
          {row.title ? (
            <p className="notifications-table__title">{row.title}</p>
          ) : null}
          {row.message ? (
            <p className="notifications-table__message">{row.message}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'channel',
      header: strings.columns.channel,
      render: (row) => (
        <Tag tone="blue" hideDefaultIcon>
          {notificationChannelLabel(row.type)}
        </Tag>
      ),
    },
    {
      key: 'status',
      header: strings.columns.status,
      render: (row) => {
        const view = notificationStatusView(row.status)
        return <Tag tone={view.tone}>{view.label}</Tag>
      },
    },
    {
      key: 'createdAt',
      header: strings.columns.timestamp,
      numeric: true,
      render: (row) => (
        <time className="tabular" dateTime={row.createdAt}>
          {formatPaymentDateTime(row.createdAt)}
        </time>
      ),
    },
  ]

  return (
    <>
      <PageTitle
        title={strings.title}
        description={strings.description}
        actions={
          <Button
            variant="secondary"
            loading={notificationsQuery.isFetching && !notificationsQuery.isPending}
            onClick={() => {
              void notificationsQuery.refetch()
            }}
          >
            {strings.refresh}
          </Button>
        }
      />

      {notificationsQuery.isPending ? (
        <div className="notifications-skeletons">
          <SkeletonCard rows={2} />
          <SkeletonCard rows={2} />
        </div>
      ) : notificationsQuery.isError && !notificationsQuery.data ? (
        <ErrorState
          message={userMessage(notificationsQuery.error)}
          requestId={requestIdOf(notificationsQuery.error)}
          onRetry={() => {
            void notificationsQuery.refetch()
          }}
        />
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={<NotificationsIcon size={20} />}
          title={strings.emptyTitle}
          description={strings.emptyDescription}
        />
      ) : (
        <Table
          ariaLabel={strings.tableLabel}
          columns={columns}
          rows={notifications}
          getRowKey={(row, index) => row.id ?? `notification-${index}`}
          footer={
            <PagePagination
              pagination={pagination}
              loading={notificationsQuery.isFetching}
              onPageChange={setPage}
            />
          }
        />
      )}
    </>
  )
}
