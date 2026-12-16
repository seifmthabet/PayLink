import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Dialog } from '../../components/Dialog'
import { EmptyState } from '../../components/EmptyState'
import { ErrorState } from '../../components/ErrorState'
import { AmountDisplay, ReferenceId, StatusBanner } from '../../components/Financial'
import { SupportIcon } from '../../components/Icons'
import { PagePagination } from '../../components/Pagination'
import { SkeletonCard } from '../../components/Skeleton'
import { Table } from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { Tag } from '../../components/Tag'
import type { TagTone } from '../../components/Tag'
import { Toast } from '../../components/Toast'
import { fieldErrorsMap, requestIdOf, userMessage } from '../../api/errors'
import type { ReconciliationItem } from '../../api/types'
import { en } from '../../i18n/en'
import { useUrlPagination } from '../../lib/pagination'
import { formatPaymentDateTime } from '../payments/format'
import { updateReconciliationItem } from './api'
import type { ReconciliationStatus, ReconciliationUpdateStatus } from './api'
import { supportKeys, useReconciliationItemsQuery } from './queries'

const copy = en.pages.support.reconciliation

const STATUS_OPTIONS: Array<{ value: '' | ReconciliationStatus; label: string }> = [
  { value: '', label: copy.allStatuses },
  { value: 'unreviewed', label: copy.status.unreviewed },
  { value: 'reviewed', label: copy.status.reviewed },
  { value: 'resolved', label: copy.status.resolved },
]

const VALID_STATUSES = new Set<string>(
  STATUS_OPTIONS.map((option) => option.value).filter(Boolean),
)

function statusTone(status: ReconciliationStatus | undefined): TagTone {
  if (status === 'resolved') return 'green'
  if (status === 'reviewed') return 'blue'
  return 'yellow'
}

type ItemAction = {
  targetStatus: ReconciliationUpdateStatus
  item: ReconciliationItem
}

export function SupportReconciliationSection() {
  const queryClient = useQueryClient()
  const notesFieldId = useId()
  const notesErrorId = `${notesFieldId}-error`

  const { page, limit, setPage, setFilters, getFilter } = useUrlPagination()
  const rawStatus = getFilter('status')
  const status: ReconciliationStatus | undefined = VALID_STATUSES.has(rawStatus)
    ? (rawStatus as ReconciliationStatus)
    : undefined

  const [action, setAction] = useState<ItemAction | null>(null)
  const [notes, setNotes] = useState('')
  const [notesError, setNotesError] = useState<string | null>(null)
  const [dialogError, setDialogError] = useState<unknown>(null)
  const [toast, setToast] = useState<string | null>(null)

  const itemsQuery = useReconciliationItemsQuery({ page, limit, status })

  const mutation = useMutation({
    mutationFn: (input: {
      id: string
      status: ReconciliationUpdateStatus
      notes?: string
    }) =>
      updateReconciliationItem(input.id, {
        status: input.status,
        ...(input.notes ? { notes: input.notes } : {}),
      }),
    onSuccess: async (updated, input) => {
      const ref =
        updated.paymentReference ?? action?.item.paymentReference ?? ''
      const label = copy.status[input.status]
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: supportKeys.reconciliationAll,
        }),
        queryClient.invalidateQueries({ queryKey: supportKeys.all }),
      ])
      setToast(copy.updatedToast(ref, label))
      setAction(null)
      setNotes('')
      setNotesError(null)
      setDialogError(null)
    },
    onError: (error) => {
      const fields = fieldErrorsMap(error)
      if (fields.notes) {
        setNotesError(fields.notes)
      }
      setDialogError(error)
    },
  })

  const openAction = (next: ItemAction) => {
    setAction(next)
    setNotes(next.item.notes ?? '')
    setNotesError(null)
    setDialogError(null)
    setToast(null)
  }

  const closeDialog = () => {
    if (mutation.isPending) return
    setAction(null)
    setNotes('')
    setNotesError(null)
    setDialogError(null)
  }

  const confirmUpdate = () => {
    if (!action || mutation.isPending) return
    setDialogError(null)
    const trimmedNotes = notes.trim()
    if (trimmedNotes.length > 1000) {
      setNotesError(copy.notesTooLong)
      return
    }

    mutation.mutate({
      id: action.item.id ?? '',
      status: action.targetStatus,
      notes: trimmedNotes || undefined,
    })
  }

  const items = itemsQuery.data?.data ?? []
  const pagination = itemsQuery.data?.pagination

  const columns: TableColumn<ReconciliationItem>[] = [
    {
      key: 'payment',
      header: copy.columns.payment,
      render: (row) => (
        <div>
          {row.paymentReference ? (
            <Link
              className="support-cell-primary mono"
              to={`/support?reference=${encodeURIComponent(row.paymentReference)}`}
            >
              {row.paymentReference}
            </Link>
          ) : (
            '—'
          )}
          {row.billerCode ? (
            <p className="support-cell-meta">{row.billerCode}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'difference',
      header: copy.columns.difference,
      render: (row) => (
        <Tag tone="unknown" hideDefaultIcon>
          {row.differenceType
            ? copy.differenceType[row.differenceType]
            : en.pages.support.unknownValue}
        </Tag>
      ),
    },
    {
      key: 'amounts',
      header: copy.columns.amounts,
      render: (row) => (
        <div className="tabular">
          <p className="support-cell-meta">
            {`${copy.payLinkLabel}: `}
            <AmountDisplay
              value={row.payLinkAmount ?? '0.00'}
              currency={en.common.currency}
              size="sm"
            />
          </p>
          <p className="support-cell-meta">
            {`${copy.billerLabel}: `}
            <AmountDisplay
              value={row.billerAmount ?? '0.00'}
              currency={en.common.currency}
              size="sm"
            />
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: copy.columns.status,
      render: (row) => (
        <Tag tone={statusTone(row.status)}>
          {row.status ? copy.status[row.status] : en.pages.support.unknownValue}
        </Tag>
      ),
    },
    {
      key: 'notes',
      header: copy.columns.notes,
      render: (row) => (
        <div>
          {row.notes ? <p>{row.notes}</p> : null}
          {row.createdAt ? (
            <p className="support-cell-meta tabular">
              {formatPaymentDateTime(row.createdAt)}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: copy.columns.actions,
      render: (row) => (
        <div className="support-row-actions">
          {row.status === 'unreviewed' ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => openAction({ targetStatus: 'reviewed', item: row })}
            >
              {copy.markReviewed}
            </Button>
          ) : null}
          {row.status !== 'resolved' ? (
            <Button
              size="sm"
              onClick={() => openAction({ targetStatus: 'resolved', item: row })}
            >
              {copy.markResolved}
            </Button>
          ) : null}
        </div>
      ),
    },
  ]

  const dialogRequestId = dialogError ? requestIdOf(dialogError) : ''
  const selected = action?.item

  return (
    <>
      {toast ? (
        <div className="support-toast">
          <Toast
            tone="success"
            message={toast}
            onDismiss={() => setToast(null)}
          />
        </div>
      ) : null}

      <Card variant="elevated">
        <div className="support-toolbar">
          <div className="field">
            <label
              className="field__label"
              htmlFor="support-reconciliation-status"
            >
              {copy.statusLabel}
            </label>
            <select
              id="support-reconciliation-status"
              className="field__input support-toolbar__select"
              value={status ?? ''}
              onChange={(event) => {
                setFilters({ status: event.target.value || undefined })
              }}
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value || 'all'} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {itemsQuery.isPending ? (
          <SkeletonCard rows={3} />
        ) : itemsQuery.isError && !itemsQuery.data ? (
          <ErrorState
            message={userMessage(itemsQuery.error)}
            requestId={requestIdOf(itemsQuery.error)}
            onRetry={() => {
              void itemsQuery.refetch()
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<SupportIcon size={20} />}
            title={copy.emptyTitle}
            description={copy.emptyDescription}
          />
        ) : (
          <Table
            ariaLabel={copy.tableLabel}
            columns={columns}
            rows={items}
            getRowKey={(row, index) =>
              row.id ?? row.paymentReference ?? `recon-${index}`
            }
            footer={
              <PagePagination
                pagination={pagination}
                loading={itemsQuery.isFetching}
                onPageChange={setPage}
              />
            }
          />
        )}
      </Card>

      <Dialog
        open={action !== null}
        onClose={closeDialog}
        title={
          action?.targetStatus === 'reviewed'
            ? copy.reviewDialogTitle
            : copy.resolveDialogTitle
        }
        description={
          action?.targetStatus === 'reviewed'
            ? copy.reviewDialogDescription
            : copy.resolveDialogDescription
        }
        footer={
          <>
            <Button
              variant="secondary"
              onClick={closeDialog}
              disabled={mutation.isPending}
            >
              {en.common.cancel}
            </Button>
            <Button loading={mutation.isPending} onClick={confirmUpdate}>
              {mutation.isPending
                ? copy.saving
                : action?.targetStatus === 'reviewed'
                  ? copy.confirmReviewed
                  : copy.confirmResolved}
            </Button>
          </>
        }
      >
        {selected ? (
          <dl className="support-dialog-summary">
            <div>
              <dt>{copy.columns.payment}</dt>
              <dd>
                {selected.paymentReference ? (
                  <ReferenceId value={selected.paymentReference} />
                ) : (
                  '—'
                )}
              </dd>
            </div>
            <div>
              <dt>{copy.columns.difference}</dt>
              <dd>
                {selected.differenceType
                  ? copy.differenceType[selected.differenceType]
                  : en.pages.support.unknownValue}
              </dd>
            </div>
            <div>
              <dt>{copy.columns.amounts}</dt>
              <dd className="tabular">
                {`${copy.payLinkLabel} ${selected.payLinkAmount ?? '0.00'} · ${copy.billerLabel} ${selected.billerAmount ?? '0.00'}`}
              </dd>
            </div>
          </dl>
        ) : null}

        <div className="field">
          <label className="field__label" htmlFor={notesFieldId}>
            {copy.notesLabel}
          </label>
          <textarea
            id={notesFieldId}
            className={[
              'field__input',
              'support-textarea',
              notesError ? 'field__input--invalid' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            rows={3}
            value={notes}
            aria-invalid={notesError ? true : undefined}
            aria-describedby={notesError ? notesErrorId : undefined}
            onChange={(event) => {
              setNotes(event.target.value)
              setNotesError(null)
              setDialogError(null)
            }}
          />
          <p className="support-counter">
            {copy.characterCount(notes.trim().length)}
          </p>
          {notesError ? (
            <p className="field__error" id={notesErrorId} role="alert">
              {notesError}
            </p>
          ) : null}
        </div>

        {dialogError ? (
          <div className="support-notice">
            <StatusBanner
              tone="error"
              role="alert"
              title={userMessage(dialogError)}
              description={
                dialogRequestId
                  ? `${en.errors.requestIdLabel}: ${dialogRequestId}`
                  : undefined
              }
            />
          </div>
        ) : null}
      </Dialog>
    </>
  )
}
