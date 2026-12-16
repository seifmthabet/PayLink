import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Dialog } from '../../components/Dialog'
import { EmptyState } from '../../components/EmptyState'
import { ErrorState } from '../../components/ErrorState'
import { AmountDisplay, ReferenceId, StatusBanner } from '../../components/Financial'
import { RefundsIcon } from '../../components/Icons'
import { PagePagination } from '../../components/Pagination'
import { SkeletonCard } from '../../components/Skeleton'
import { Table } from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { Tag } from '../../components/Tag'
import { Toast } from '../../components/Toast'
import { fieldErrorsMap, requestIdOf, userMessage } from '../../api/errors'
import type { RefundRequest } from '../../api/types'
import { en } from '../../i18n/en'
import { useUrlPagination } from '../../lib/pagination'
import { formatPaymentDateTime } from '../payments/format'
import { refundKeys } from '../refunds/queries'
import { refundStatusView } from '../refunds/status'
import { approveRefundRequest, rejectRefundRequest } from './api'
import type { SupportRefundStatus } from './api'
import { supportKeys, useSupportRefundRequestsQuery } from './queries'

const copy = en.pages.support.refunds

const STATUS_OPTIONS: Array<{ value: SupportRefundStatus; label: string }> = [
  { value: 'pending', label: copy.status.pending },
  { value: 'approved', label: copy.status.approved },
  { value: 'rejected', label: copy.status.rejected },
]

const VALID_STATUSES = new Set<string>(STATUS_OPTIONS.map((o) => o.value))

type RefundDecision = { type: 'approve' | 'reject'; request: RefundRequest }

export function SupportRefundsSection() {
  const queryClient = useQueryClient()
  const reasonFieldId = useId()
  const reasonErrorId = `${reasonFieldId}-error`

  const { page, limit, setPage, setFilters, getFilter } = useUrlPagination()
  const rawStatus = getFilter('status')
  const status: SupportRefundStatus = VALID_STATUSES.has(rawStatus)
    ? (rawStatus as SupportRefundStatus)
    : 'pending'

  const [decision, setDecision] = useState<RefundDecision | null>(null)
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState<string | null>(null)
  const [dialogError, setDialogError] = useState<unknown>(null)
  const [toast, setToast] = useState<string | null>(null)

  const refundsQuery = useSupportRefundRequestsQuery({ page, limit, status })

  const mutation = useMutation({
    mutationFn: (input: {
      type: 'approve' | 'reject'
      id: string
      reason: string
    }) =>
      input.type === 'approve'
        ? approveRefundRequest(input.id)
        : rejectRefundRequest(input.id, input.reason),
    onSuccess: async (updated, input) => {
      const ref =
        updated.paymentReference ?? decision?.request.paymentReference ?? ''
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: supportKeys.refundsAll }),
        queryClient.invalidateQueries({ queryKey: supportKeys.paymentsAll }),
        queryClient.invalidateQueries({ queryKey: supportKeys.all }),
        queryClient.invalidateQueries({ queryKey: refundKeys.all }),
      ])
      setToast(
        input.type === 'approve'
          ? copy.approvedToast(ref)
          : copy.rejectedToast(ref),
      )
      setDecision(null)
      setReason('')
      setReasonError(null)
      setDialogError(null)
    },
    onError: (error) => {
      const fields = fieldErrorsMap(error)
      if (fields.reason) {
        setReasonError(fields.reason)
      }
      setDialogError(error)
    },
  })

  const openDecision = (next: RefundDecision) => {
    setDecision(next)
    setReason('')
    setReasonError(null)
    setDialogError(null)
    setToast(null)
  }

  const closeDialog = () => {
    if (mutation.isPending) return
    setDecision(null)
    setReason('')
    setReasonError(null)
    setDialogError(null)
  }

  const confirmDecision = () => {
    if (!decision || mutation.isPending) return
    setDialogError(null)
    const trimmed = reason.trim()

    if (
      decision.type === 'reject' &&
      (trimmed.length < 3 || trimmed.length > 500)
    ) {
      setReasonError(copy.rejectReasonError)
      return
    }

    mutation.mutate({
      type: decision.type,
      id: decision.request.id ?? '',
      reason: trimmed,
    })
  }

  const requests = refundsQuery.data?.data ?? []
  const pagination = refundsQuery.data?.pagination

  const columns: TableColumn<RefundRequest>[] = [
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
          {row.customerId ? (
            <p className="support-cell-meta mono-sm">{row.customerId}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'reason',
      header: copy.columns.reason,
      render: (row) => (
        <div>
          <p>{row.reason}</p>
          {row.reviewNotes ? (
            <p className="support-cell-meta">
              {`${en.pages.refunds.reviewNotesLabel}: ${row.reviewNotes}`}
            </p>
          ) : null}
          {row.reviewedAt ? (
            <p className="support-cell-meta tabular">
              {en.pages.refunds.reviewedLabel(
                formatPaymentDateTime(row.reviewedAt),
              )}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'amount',
      header: copy.columns.amount,
      align: 'end',
      numeric: true,
      render: (row) => (
        <AmountDisplay
          value={row.amount ?? '0.00'}
          currency={en.common.currency}
        />
      ),
    },
    {
      key: 'status',
      header: copy.columns.status,
      render: (row) => {
        const view = refundStatusView(row.status)
        return <Tag tone={view.tone}>{view.label}</Tag>
      },
    },
    {
      key: 'createdAt',
      header: copy.columns.submitted,
      numeric: true,
      render: (row) => (
        <time className="tabular" dateTime={row.createdAt}>
          {formatPaymentDateTime(row.createdAt)}
        </time>
      ),
    },
    {
      key: 'actions',
      header: copy.columns.actions,
      render: (row) => (
        <div className="support-row-actions">
          {row.status === 'pending' ? (
            <>
              <Button
                size="sm"
                onClick={() => openDecision({ type: 'approve', request: row })}
              >
                {copy.approveAction}
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => openDecision({ type: 'reject', request: row })}
              >
                {copy.rejectAction}
              </Button>
            </>
          ) : row.paymentReference ? (
            <Link
              className="btn btn--secondary btn--sm"
              to={`/support?reference=${encodeURIComponent(row.paymentReference)}`}
            >
              {copy.inspectPayment}
            </Link>
          ) : null}
        </div>
      ),
    },
  ]

  const dialogRequestId = dialogError ? requestIdOf(dialogError) : ''
  const selected = decision?.request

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
            <label className="field__label" htmlFor="support-refunds-status">
              {copy.statusLabel}
            </label>
            <select
              id="support-refunds-status"
              className="field__input support-toolbar__select"
              value={status}
              onChange={(event) => {
                setFilters({ status: event.target.value })
              }}
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {refundsQuery.isPending ? (
          <SkeletonCard rows={3} />
        ) : refundsQuery.isError && !refundsQuery.data ? (
          <ErrorState
            message={userMessage(refundsQuery.error)}
            requestId={requestIdOf(refundsQuery.error)}
            onRetry={() => {
              void refundsQuery.refetch()
            }}
          />
        ) : requests.length === 0 ? (
          <EmptyState
            icon={<RefundsIcon size={20} />}
            title={copy.emptyTitle}
            description={copy.emptyDescription}
          />
        ) : (
          <Table
            ariaLabel={copy.tableLabel}
            columns={columns}
            rows={requests}
            getRowKey={(row, index) => row.id ?? `support-refund-${index}`}
            footer={
              <PagePagination
                pagination={pagination}
                loading={refundsQuery.isFetching}
                onPageChange={setPage}
              />
            }
          />
        )}
      </Card>

      <Dialog
        open={decision !== null}
        onClose={closeDialog}
        title={
          decision?.type === 'approve'
            ? copy.approveDialogTitle
            : copy.rejectDialogTitle
        }
        description={
          decision?.type === 'approve'
            ? copy.approveDialogDescription
            : copy.rejectDialogDescription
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
            <Button
              variant={decision?.type === 'reject' ? 'danger' : 'primary'}
              loading={mutation.isPending}
              onClick={confirmDecision}
            >
              {decision?.type === 'approve'
                ? mutation.isPending
                  ? copy.approving
                  : copy.confirmApprove
                : mutation.isPending
                  ? copy.rejecting
                  : copy.confirmReject}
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
              <dt>{copy.columns.amount}</dt>
              <dd>
                <AmountDisplay
                  value={selected.amount ?? '0.00'}
                  currency={en.common.currency}
                />
              </dd>
            </div>
            {selected.reason ? (
              <div>
                <dt>{copy.columns.reason}</dt>
                <dd>{selected.reason}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}

        {decision?.type === 'reject' ? (
          <div className="field">
            <label className="field__label" htmlFor={reasonFieldId}>
              {copy.rejectReasonLabel}
            </label>
            <textarea
              id={reasonFieldId}
              className={[
                'field__input',
                'support-textarea',
                reasonError ? 'field__input--invalid' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              rows={3}
              value={reason}
              aria-invalid={reasonError ? true : undefined}
              aria-describedby={reasonError ? reasonErrorId : undefined}
              onChange={(event) => {
                setReason(event.target.value)
                setReasonError(null)
                setDialogError(null)
              }}
            />
            <p className="support-counter">
              {copy.characterCount(reason.trim().length)}
            </p>
            {reasonError ? (
              <p className="field__error" id={reasonErrorId} role="alert">
                {reasonError}
              </p>
            ) : null}
          </div>
        ) : null}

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
