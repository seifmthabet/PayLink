import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Dialog } from '../../components/Dialog'
import { EmptyState } from '../../components/EmptyState'
import { ErrorState } from '../../components/ErrorState'
import { Field } from '../../components/Field'
import { StatusBanner } from '../../components/Financial'
import { PagePagination } from '../../components/Pagination'
import { SkeletonCard } from '../../components/Skeleton'
import { Table } from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { Tag } from '../../components/Tag'
import { Toast } from '../../components/Toast'
import { fieldErrorsMap, requestIdOf, userMessage } from '../../api/errors'
import type { Promotion } from '../../api/types'
import { en } from '../../i18n/en'
import { useUrlPagination } from '../../lib/pagination'
import { formatPaymentDateTime } from '../payments/format'
import { createPromotion, updatePromotion } from './api'
import {
  adminKeys,
  useAdminBillersQuery,
  usePromotionsQuery,
} from './queries'

const copy = en.pages.admin.promotions

function toLocalDateTimeInput(iso: string | undefined): string {
  if (!iso) return ''
  return iso.slice(0, 16)
}

function toIsoDateTime(value: string): string {
  if (!value) return ''
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString()
}

type PromoDialogState =
  | { mode: 'create' }
  | { mode: 'edit'; promotion: Promotion }
  | null

export function AdminPromotionsSection() {
  const queryClient = useQueryClient()
  const { page, limit, setPage } = useUrlPagination()

  const promotionsQuery = usePromotionsQuery(page, limit)
  const billersQuery = useAdminBillersQuery(1, 100, 'all')

  const [dialog, setDialog] = useState<PromoDialogState>(null)
  const [billerCode, setBillerCode] = useState('')
  const [startsAt, setStartsAt] = useState('')
  const [endsAt, setEndsAt] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [apiError, setApiError] = useState<unknown>(null)
  const [toast, setToast] = useState<string | null>(null)

  const saveMutation = useMutation({
    mutationFn: () => {
      if (dialog?.mode === 'edit' && dialog.promotion.id) {
        return updatePromotion(dialog.promotion.id, {
          startsAt: toIsoDateTime(startsAt),
          endsAt: toIsoDateTime(endsAt),
          isActive,
        })
      }
      return createPromotion({
        billerCode: billerCode.trim(),
        startsAt: toIsoDateTime(startsAt),
        endsAt: toIsoDateTime(endsAt),
        isActive,
      })
    },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.promotionsAll })
      setToast(
        dialog?.mode === 'edit'
          ? copy.updatedToast(saved.billerCode)
          : copy.createdToast(saved.billerCode),
      )
      setDialog(null)
      setErrors({})
      setApiError(null)
    },
    onError: (error) => {
      const serverFields = fieldErrorsMap(error)
      if (Object.keys(serverFields).length > 0) {
        setErrors((prev) => ({ ...prev, ...serverFields }))
      }
      setApiError(error)
    },
  })

  const toggleMutation = useMutation({
    mutationFn: (promotion: Promotion) =>
      updatePromotion(promotion.id ?? '', {
        isActive: promotion.isActive === false,
      }),
    onSuccess: async (updated) => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.promotionsAll })
      setToast(copy.updatedToast(updated.billerCode))
    },
  })

  const openCreate = () => {
    const firstBiller = billersQuery.data?.data?.[0]?.code ?? ''
    setToast(null)
    setBillerCode(firstBiller)
    setStartsAt('2026-03-01T00:00')
    setEndsAt('2026-03-31T23:59')
    setIsActive(true)
    setErrors({})
    setApiError(null)
    setDialog({ mode: 'create' })
  }

  const openEdit = (promotion: Promotion) => {
    setToast(null)
    setBillerCode(promotion.billerCode)
    setStartsAt(toLocalDateTimeInput(promotion.startsAt))
    setEndsAt(toLocalDateTimeInput(promotion.endsAt))
    setIsActive(promotion.isActive !== false)
    setErrors({})
    setApiError(null)
    setDialog({ mode: 'edit', promotion })
  }

  const submitDialog = () => {
    if (!dialog || saveMutation.isPending) return
    setApiError(null)
    const nextErrors: Record<string, string> = {}

    if (dialog.mode === 'create' && !billerCode.trim()) {
      nextErrors.billerCode = copy.billerCodeError
    }
    if (!startsAt) nextErrors.startsAt = copy.dateOrderError
    if (!endsAt) nextErrors.endsAt = copy.dateOrderError
    if (
      startsAt &&
      endsAt &&
      Date.parse(toIsoDateTime(endsAt)) <= Date.parse(toIsoDateTime(startsAt))
    ) {
      nextErrors.endsAt = copy.dateOrderError
    }

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    saveMutation.mutate()
  }

  const promotions = promotionsQuery.data?.data ?? []
  const pagination = promotionsQuery.data?.pagination
  const billerOptions = billersQuery.data?.data ?? []

  const columns: TableColumn<Promotion>[] = [
    {
      key: 'billerCode',
      header: copy.columns.billerCode,
      render: (row) => <span className="mono">{row.billerCode}</span>,
    },
    {
      key: 'startsAt',
      header: copy.columns.startsAt,
      numeric: true,
      render: (row) => (
        <span className="tabular">{formatPaymentDateTime(row.startsAt)}</span>
      ),
    },
    {
      key: 'endsAt',
      header: copy.columns.endsAt,
      numeric: true,
      render: (row) => (
        <span className="tabular">{formatPaymentDateTime(row.endsAt)}</span>
      ),
    },
    {
      key: 'status',
      header: copy.columns.status,
      render: (row) => {
        const active = row.isActive !== false
        return (
          <Tag tone={active ? 'green' : 'gray'}>
            {active ? copy.active : copy.inactive}
          </Tag>
        )
      },
    },
    {
      key: 'actions',
      header: copy.columns.actions,
      align: 'end',
      render: (row) => (
        <div className="admin-row-actions">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => openEdit(row)}
          >
            {copy.editAction}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            loading={
              toggleMutation.isPending && toggleMutation.variables?.id === row.id
            }
            onClick={() => toggleMutation.mutate(row)}
          >
            {row.isActive !== false
              ? copy.toggleDeactivate
              : copy.toggleActivate}
          </Button>
        </div>
      ),
    },
  ]

  const errorRequestId = apiError ? requestIdOf(apiError) : ''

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
          <Button onClick={openCreate}>{copy.createButton}</Button>
        </div>

        <div className="admin-table-wrap">
          {promotionsQuery.isPending ? (
            <SkeletonCard rows={2} />
          ) : promotionsQuery.isError && !promotionsQuery.data ? (
            <ErrorState
              message={userMessage(promotionsQuery.error)}
              requestId={requestIdOf(promotionsQuery.error)}
              onRetry={() => {
                void promotionsQuery.refetch()
              }}
            />
          ) : promotions.length === 0 ? (
            <EmptyState
              title={copy.emptyTitle}
              description={copy.emptyDescription}
            />
          ) : (
            <Table
              ariaLabel={copy.tableLabel}
              columns={columns}
              rows={promotions}
              getRowKey={(row, index) => row.id ?? `promo-${index}`}
              footer={
                <PagePagination
                  pagination={pagination}
                  loading={promotionsQuery.isFetching}
                  onPageChange={setPage}
                />
              }
            />
          )}
        </div>
      </Card>

      <Dialog
        open={dialog !== null}
        onClose={() => {
          if (!saveMutation.isPending) setDialog(null)
        }}
        title={
          dialog?.mode === 'edit'
            ? copy.editDialogTitle
            : copy.createDialogTitle
        }
        description={
          dialog?.mode === 'edit'
            ? copy.editDialogDescription
            : copy.createDialogDescription
        }
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setDialog(null)}
              disabled={saveMutation.isPending}
            >
              {en.common.cancel}
            </Button>
            <Button loading={saveMutation.isPending} onClick={submitDialog}>
              {saveMutation.isPending ? copy.saving : copy.saveButton}
            </Button>
          </>
        }
      >
        <div className="admin-form">
          {dialog?.mode === 'create' ? (
            billerOptions.length > 0 ? (
              <div className="field">
                <label className="field__label" htmlFor="promo-biller-code">
                  {copy.billerCodeLabel}
                </label>
                <select
                  id="promo-biller-code"
                  className="field__input"
                  value={billerCode}
                  onChange={(event) => {
                    setBillerCode(event.target.value)
                    setErrors((prev) => ({ ...prev, billerCode: '' }))
                  }}
                >
                  {billerOptions.map((biller) => (
                    <option
                      key={biller.id ?? biller.code}
                      value={biller.code ?? ''}
                    >
                      {`${biller.name ?? biller.code} (${biller.code})`}
                    </option>
                  ))}
                </select>
                {errors.billerCode ? (
                  <p className="field__error">{errors.billerCode}</p>
                ) : null}
              </div>
            ) : (
              <Field
                label={copy.billerCodeLabel}
                value={billerCode}
                error={errors.billerCode}
                onChange={(event) => {
                  setBillerCode(event.target.value)
                  setErrors((prev) => ({ ...prev, billerCode: '' }))
                }}
              />
            )
          ) : null}

          <div className="admin-form-grid">
            <Field
              label={copy.startsAtLabel}
              type="datetime-local"
              value={startsAt}
              error={errors.startsAt}
              onChange={(event) => {
                setStartsAt(event.target.value)
                setErrors((prev) => ({ ...prev, startsAt: '', endsAt: '' }))
              }}
            />
            <Field
              label={copy.endsAtLabel}
              type="datetime-local"
              value={endsAt}
              error={errors.endsAt}
              onChange={(event) => {
                setEndsAt(event.target.value)
                setErrors((prev) => ({ ...prev, endsAt: '' }))
              }}
            />
          </div>

          <label className="admin-checkbox">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(event) => setIsActive(event.target.checked)}
            />
            <span>{copy.isActiveLabel}</span>
          </label>

          {apiError ? (
            <StatusBanner
              tone="error"
              role="alert"
              title={userMessage(apiError)}
              description={
                errorRequestId
                  ? `${en.errors.requestIdLabel}: ${errorRequestId}`
                  : undefined
              }
            />
          ) : null}
        </div>
      </Dialog>
    </>
  )
}
