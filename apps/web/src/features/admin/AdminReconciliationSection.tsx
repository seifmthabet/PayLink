import { useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Dialog } from '../../components/Dialog'
import { EmptyState } from '../../components/EmptyState'
import { ErrorState } from '../../components/ErrorState'
import { Field } from '../../components/Field'
import { ReferenceId, StatusBanner } from '../../components/Financial'
import { PagePagination } from '../../components/Pagination'
import { SkeletonCard } from '../../components/Skeleton'
import { Table } from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { Tag } from '../../components/Tag'
import type { TagTone } from '../../components/Tag'
import { Toast } from '../../components/Toast'
import { requestIdOf, userMessage } from '../../api/errors'
import type { ReconciliationJob } from '../../api/types'
import { en } from '../../i18n/en'
import { useUrlPagination } from '../../lib/pagination'
import { formatPaymentDateTime } from '../payments/format'
import { runReconciliation } from './api'
import {
  adminKeys,
  useReconciliationJobQuery,
  useReconciliationJobsQuery,
} from './queries'

const copy = en.pages.admin.reconciliation

function defaultBusinessDate(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function statusTone(status: ReconciliationJob['status']): TagTone {
  switch (status) {
    case 'completed':
      return 'green'
    case 'failed':
      return 'red'
    case 'processing':
      return 'blue'
    case 'queued':
    default:
      return 'yellow'
  }
}

export function AdminReconciliationSection() {
  const queryClient = useQueryClient()
  const { page, limit, setPage } = useUrlPagination()
  const [businessDate, setBusinessDate] = useState(defaultBusinessDate)
  const [dateError, setDateError] = useState<string | null>(null)
  const [runApiError, setRunApiError] = useState<unknown>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [inspectId, setInspectId] = useState<string>('')

  const jobsQuery = useReconciliationJobsQuery(page, limit)
  const jobDetailQuery = useReconciliationJobQuery(inspectId)

  const runMutation = useMutation({
    mutationFn: runReconciliation,
    onSuccess: async (job) => {
      await queryClient.invalidateQueries({
        queryKey: adminKeys.reconciliationJobsAll,
      })
      setToast(copy.startedToast(job.businessDate ?? businessDate))
      setRunApiError(null)
    },
    onError: (error) => {
      setRunApiError(error)
    },
  })

  const handleRun = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setToast(null)
    setRunApiError(null)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(businessDate)) {
      setDateError(copy.dateError)
      return
    }
    setDateError(null)
    runMutation.mutate(businessDate)
  }

  const jobs = jobsQuery.data?.data ?? []
  const pagination = jobsQuery.data?.pagination
  const inspected = jobDetailQuery.data
  const runRequestId = runApiError ? requestIdOf(runApiError) : ''

  const columns: TableColumn<ReconciliationJob>[] = [
    {
      key: 'businessDate',
      header: copy.columns.businessDate,
      render: (row) => (
        <div>
          <p className="admin-billerCell__name tabular">
            {row.businessDate ?? '—'}
          </p>
          {row.id ? (
            <p className="admin-row__meta mono-sm">{row.id}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'status',
      header: copy.columns.status,
      render: (row) => (
        <Tag tone={statusTone(row.status)}>
          {row.status ? copy.status[row.status] : '—'}
        </Tag>
      ),
    },
    {
      key: 'itemsFound',
      header: copy.columns.itemsFound,
      align: 'end',
      numeric: true,
      render: (row) => (
        <span className="tabular">{row.itemsFound ?? 0}</span>
      ),
    },
    {
      key: 'itemsFlagged',
      header: copy.columns.itemsFlagged,
      align: 'end',
      numeric: true,
      render: (row) => (
        <span className="tabular">{row.itemsFlagged ?? 0}</span>
      ),
    },
    {
      key: 'timestamps',
      header: copy.columns.timestamps,
      numeric: true,
      render: (row) => (
        <div className="tabular">
          <p>{formatPaymentDateTime(row.createdAt)}</p>
          {row.completedAt ? (
            <p className="admin-row__meta">
              {formatPaymentDateTime(row.completedAt)}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: copy.columns.actions,
      align: 'end',
      render: (row) =>
        row.id ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setInspectId(row.id ?? '')}
          >
            {copy.inspectButton}
          </Button>
        ) : null,
    },
  ]

  return (
    <>
      {toast ? (
        <div className="admin-notice">
          <Toast
            tone="success"
            message={toast}
            onDismiss={() => setToast(null)}
          />
        </div>
      ) : null}

      <Card variant="elevated">
        <div className="admin-section__head">
          <div>
            <h2 className="admin-heading">{copy.title}</h2>
            <p className="admin-note">{copy.description}</p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            loading={jobsQuery.isFetching && !jobsQuery.isPending}
            onClick={() => {
              void jobsQuery.refetch()
            }}
          >
            {copy.refreshButton}
          </Button>
        </div>

        <form className="admin-toolbar admin-notice" onSubmit={handleRun} noValidate>
          <div className="admin-date">
            <Field
              label={copy.businessDateLabel}
              type="date"
              value={businessDate}
              error={dateError ?? undefined}
              onChange={(event) => {
                setBusinessDate(event.target.value)
                setDateError(null)
              }}
            />
          </div>
          <div className="admin-toolbar__actions">
            <Button type="submit" loading={runMutation.isPending}>
              {runMutation.isPending ? copy.running : copy.runButton}
            </Button>
          </div>
        </form>

        {runApiError ? (
          <div className="admin-notice">
            <StatusBanner
              tone="error"
              role="alert"
              title={userMessage(runApiError)}
              description={
                runRequestId
                  ? `${en.errors.requestIdLabel}: ${runRequestId}`
                  : undefined
              }
            />
          </div>
        ) : null}

        <div className="admin-table-wrap">
          {jobsQuery.isPending ? (
            <SkeletonCard rows={2} />
          ) : jobsQuery.isError && !jobsQuery.data ? (
            <ErrorState
              message={userMessage(jobsQuery.error)}
              requestId={requestIdOf(jobsQuery.error)}
              onRetry={() => {
                void jobsQuery.refetch()
              }}
            />
          ) : jobs.length === 0 ? (
            <EmptyState
              title={copy.emptyTitle}
              description={copy.emptyDescription}
            />
          ) : (
            <Table
              ariaLabel={copy.tableLabel}
              columns={columns}
              rows={jobs}
              getRowKey={(row, index) => row.id ?? `recon-job-${index}`}
              footer={
                <PagePagination
                  pagination={pagination}
                  loading={jobsQuery.isFetching}
                  onPageChange={setPage}
                />
              }
            />
          )}
        </div>
      </Card>

      <Dialog
        open={inspectId !== ''}
        onClose={() => setInspectId('')}
        title={copy.detailDialogTitle}
        description={copy.detailDialogDescription}
        footer={
          <>
            <Button
              variant="secondary"
              loading={jobDetailQuery.isFetching}
              onClick={() => {
                void jobDetailQuery.refetch()
              }}
            >
              {copy.refreshButton}
            </Button>
            <Button onClick={() => setInspectId('')}>
              {en.common.dismiss}
            </Button>
          </>
        }
      >
        {jobDetailQuery.isPending ? (
          <SkeletonCard rows={2} />
        ) : jobDetailQuery.isError ? (
          <ErrorState
            message={userMessage(jobDetailQuery.error)}
            requestId={requestIdOf(jobDetailQuery.error)}
            onRetry={() => {
              void jobDetailQuery.refetch()
            }}
          />
        ) : inspected ? (
          <dl className="admin-dialog-summary">
            <div>
              <dt>{copy.businessDateLabel}</dt>
              <dd className="tabular">{inspected.businessDate ?? '—'}</dd>
            </div>
            <div>
              <dt>{copy.columns.status}</dt>
              <dd>
                <Tag tone={statusTone(inspected.status)}>
                  {inspected.status ? copy.status[inspected.status] : '—'}
                </Tag>
              </dd>
            </div>
            <div>
              <dt>{copy.columns.itemsFound}</dt>
              <dd className="tabular">{inspected.itemsFound ?? 0}</dd>
            </div>
            <div>
              <dt>{copy.columns.itemsFlagged}</dt>
              <dd className="tabular">{inspected.itemsFlagged ?? 0}</dd>
            </div>
            {inspected.id ? (
              <div>
                <dt>Job ID</dt>
                <dd>
                  <ReferenceId value={inspected.id} />
                </dd>
              </div>
            ) : null}
            {inspected.errorMessage ? (
              <div>
                <dt>{copy.errorLabel}</dt>
                <dd>{inspected.errorMessage}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
      </Dialog>
    </>
  )
}
