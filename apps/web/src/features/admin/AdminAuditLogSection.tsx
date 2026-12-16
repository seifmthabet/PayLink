import { useState } from 'react'
import type { FormEvent } from 'react'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { ErrorState } from '../../components/ErrorState'
import { Field } from '../../components/Field'
import { ReferenceId } from '../../components/Financial'
import { PagePagination } from '../../components/Pagination'
import { SkeletonCard } from '../../components/Skeleton'
import { Table } from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { Tag } from '../../components/Tag'
import { requestIdOf, userMessage } from '../../api/errors'
import type { AuditLog } from '../../api/types'
import { en } from '../../i18n/en'
import { useUrlPagination } from '../../lib/pagination'
import { formatPaymentDateTime } from '../payments/format'
import { useAuditLogsQuery } from './queries'

const copy = en.pages.admin.auditLog
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function AdminAuditLogSection() {
  const { page, limit, setPage, setFilters, getFilter } = useUrlPagination()

  const activeActorId = getFilter('actorId')
  const activeAction = getFilter('action')
  const activeFrom = getFilter('from')
  const activeTo = getFilter('to')

  const [actorIdDraft, setActorIdDraft] = useState(activeActorId)
  const [actionDraft, setActionDraft] = useState(activeAction)
  const [fromDraft, setFromDraft] = useState(activeFrom)
  const [toDraft, setToDraft] = useState(activeTo)
  const [errors, setErrors] = useState<{ actorId?: string; date?: string }>({})

  const auditQuery = useAuditLogsQuery({
    page,
    limit,
    actorId: UUID_PATTERN.test(activeActorId) ? activeActorId : undefined,
    action: activeAction || undefined,
    from: activeFrom ? `${activeFrom}T00:00:00.000Z` : undefined,
    to: activeTo ? `${activeTo}T23:59:59.999Z` : undefined,
  })

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmedActor = actorIdDraft.trim()
    const nextErrors: { actorId?: string; date?: string } = {}

    if (trimmedActor && !UUID_PATTERN.test(trimmedActor)) {
      nextErrors.actorId = copy.actorIdInvalid
    }
    if (fromDraft && toDraft && fromDraft > toDraft) {
      nextErrors.date = copy.dateRangeError
    }

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setFilters({
      actorId: trimmedActor || undefined,
      action: actionDraft.trim() || undefined,
      from: fromDraft || undefined,
      to: toDraft || undefined,
    })
  }

  const clearFilters = () => {
    setActorIdDraft('')
    setActionDraft('')
    setFromDraft('')
    setToDraft('')
    setErrors({})
    setFilters({
      actorId: undefined,
      action: undefined,
      from: undefined,
      to: undefined,
    })
  }

  const logs = auditQuery.data?.data ?? []
  const pagination = auditQuery.data?.pagination

  const columns: TableColumn<AuditLog>[] = [
    {
      key: 'action',
      header: copy.columns.action,
      render: (row) => (
        <div>
          <Tag tone="blue" hideDefaultIcon>
            {row.action ?? '—'}
          </Tag>
          {row.resourceType || row.resourceId ? (
            <p className="admin-row__meta mono-sm">
              {[row.resourceType, row.resourceId].filter(Boolean).join(': ')}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actorId',
      header: copy.columns.actor,
      render: (row) =>
        row.actorId ? <ReferenceId value={row.actorId} /> : '—',
    },
    {
      key: 'reason',
      header: copy.columns.reason,
      render: (row) => (
        <div>
          {row.reason ? <p>{row.reason}</p> : null}
          {row.metadata && Object.keys(row.metadata).length > 0 ? (
            <p className="admin-metadata mono">
              {JSON.stringify(row.metadata)}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'createdAt',
      header: copy.columns.timestamp,
      numeric: true,
      render: (row) => (
        <time className="tabular" dateTime={row.createdAt}>
          {formatPaymentDateTime(row.createdAt)}
        </time>
      ),
    },
  ]

  return (
    <Card variant="elevated">
      <div className="admin-section__head">
        <div>
          <h2 className="admin-heading">{copy.title}</h2>
          <p className="admin-note">{copy.description}</p>
        </div>
      </div>

      <form
        className="admin-toolbar admin-notice"
        onSubmit={applyFilters}
        noValidate
      >
        <div className="admin-toolbar__field">
          <Field
            label={copy.actorIdLabel}
            placeholder="44444444-4444-4444-8444-444444444444"
            error={errors.actorId}
            value={actorIdDraft}
            onChange={(event) => {
              setActorIdDraft(event.target.value)
              setErrors((prev) => ({ ...prev, actorId: undefined }))
            }}
          />
        </div>
        <div className="admin-toolbar__field">
          <Field
            label={copy.actionLabel}
            placeholder={copy.actionPlaceholder}
            value={actionDraft}
            onChange={(event) => setActionDraft(event.target.value)}
          />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="audit-from">
            {copy.fromLabel}
          </label>
          <input
            id="audit-from"
            className="field__input"
            type="date"
            value={fromDraft}
            onChange={(event) => {
              setFromDraft(event.target.value)
              setErrors((prev) => ({ ...prev, date: undefined }))
            }}
          />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="audit-to">
            {copy.toLabel}
          </label>
          <input
            id="audit-to"
            className="field__input"
            type="date"
            value={toDraft}
            aria-invalid={errors.date ? true : undefined}
            onChange={(event) => {
              setToDraft(event.target.value)
              setErrors((prev) => ({ ...prev, date: undefined }))
            }}
          />
        </div>
        <div className="admin-toolbar__actions">
          <Button type="submit" loading={auditQuery.isFetching}>
            {copy.applyFilters}
          </Button>
          <Button type="button" variant="secondary" onClick={clearFilters}>
            {copy.clearFilters}
          </Button>
        </div>
      </form>

      {errors.date ? (
        <p className="field__error admin-notice" role="alert">
          {errors.date}
        </p>
      ) : null}

      <div className="admin-table-wrap">
        {auditQuery.isPending ? (
          <SkeletonCard rows={2} />
        ) : auditQuery.isError && !auditQuery.data ? (
          <ErrorState
            message={userMessage(auditQuery.error)}
            requestId={requestIdOf(auditQuery.error)}
            onRetry={() => {
              void auditQuery.refetch()
            }}
          />
        ) : logs.length === 0 ? (
          <EmptyState
            title={copy.emptyTitle}
            description={copy.emptyDescription}
            action={
              activeActorId || activeAction || activeFrom || activeTo ? (
                <Button variant="secondary" onClick={clearFilters}>
                  {copy.clearFilters}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <Table
            ariaLabel={copy.tableLabel}
            columns={columns}
            rows={logs}
            getRowKey={(row, index) => row.id ?? `audit-${index}`}
            footer={
              <PagePagination
                pagination={pagination}
                loading={auditQuery.isFetching}
                onPageChange={setPage}
              />
            }
          />
        )}
      </div>
    </Card>
  )
}
