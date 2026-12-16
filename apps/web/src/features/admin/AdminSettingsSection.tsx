import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Dialog } from '../../components/Dialog'
import { EmptyState } from '../../components/EmptyState'
import { ErrorState } from '../../components/ErrorState'
import { Field } from '../../components/Field'
import { StatusBanner } from '../../components/Financial'
import { SkeletonCard } from '../../components/Skeleton'
import { Table } from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { Tag } from '../../components/Tag'
import { Toast } from '../../components/Toast'
import { fieldErrorsMap, requestIdOf, userMessage } from '../../api/errors'
import type { Setting } from '../../api/types'
import { en } from '../../i18n/en'
import { formatPaymentDateTime } from '../payments/format'
import { updateSetting } from './api'
import { adminKeys, useSettingsQuery } from './queries'

const copy = en.pages.admin.settings

export function AdminSettingsSection() {
  const queryClient = useQueryClient()
  const settingsQuery = useSettingsQuery()

  const [editing, setEditing] = useState<Setting | null>(null)
  const [rawValue, setRawValue] = useState('')
  const [boolValue, setBoolValue] = useState(false)
  const [valueError, setValueError] = useState<string | null>(null)
  const [apiError, setApiError] = useState<unknown>(null)
  const [toast, setToast] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: (input: {
      key: string
      value: string | number | boolean
    }) => updateSetting(input.key, input.value),
    onSuccess: async (updated) => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.settings })
      setToast(copy.updatedToast(updated.key))
      setEditing(null)
      setValueError(null)
      setApiError(null)
    },
    onError: (error) => {
      const serverFields = fieldErrorsMap(error)
      if (serverFields.value) {
        setValueError(serverFields.value)
      }
      setApiError(error)
    },
  })

  const openEdit = (setting: Setting) => {
    setToast(null)
    setValueError(null)
    setApiError(null)
    setEditing(setting)
    if (setting.type === 'boolean') {
      setBoolValue(Boolean(setting.value))
    } else {
      setRawValue(String(setting.value ?? ''))
    }
  }

  const handleSave = () => {
    if (!editing || mutation.isPending) return
    setApiError(null)

    if (editing.type === 'boolean') {
      mutation.mutate({ key: editing.key, value: boolValue })
      return
    }

    const trimmed = rawValue.trim()
    if (!trimmed) {
      setValueError(copy.invalidString)
      return
    }

    if (editing.type === 'integer') {
      const parsed = Number(trimmed)
      if (!Number.isInteger(parsed)) {
        setValueError(copy.invalidInteger)
        return
      }
      mutation.mutate({ key: editing.key, value: parsed })
      return
    }

    if (editing.type === 'number') {
      const parsed = Number(trimmed)
      if (!Number.isFinite(parsed)) {
        setValueError(copy.invalidNumber)
        return
      }
      mutation.mutate({ key: editing.key, value: parsed })
      return
    }

    mutation.mutate({ key: editing.key, value: trimmed })
  }

  const settings = settingsQuery.data ?? []

  const columns: TableColumn<Setting>[] = [
    {
      key: 'key',
      header: copy.columns.key,
      render: (row) => (
        <div>
          <p className="admin-billerCell__name mono">{row.key}</p>
          {row.description ? (
            <p className="admin-row__meta">{row.description}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'type',
      header: copy.columns.type,
      render: (row) => (
        <Tag tone="gray" hideDefaultIcon>
          {row.type}
        </Tag>
      ),
    },
    {
      key: 'value',
      header: copy.columns.value,
      render: (row) => (
        <span className="mono">{String(row.value)}</span>
      ),
    },
    {
      key: 'updatedAt',
      header: copy.columns.updated,
      numeric: true,
      render: (row) => (
        <span className="tabular">{formatPaymentDateTime(row.updatedAt)}</span>
      ),
    },
    {
      key: 'actions',
      header: copy.columns.actions,
      align: 'end',
      render: (row) => (
        <Button
          size="sm"
          variant="secondary"
          aria-label={`${copy.editButton} ${row.key}`}
          onClick={() => openEdit(row)}
        >
          {copy.editButton}
        </Button>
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
        </div>

        <div className="admin-table-wrap">
          {settingsQuery.isPending ? (
            <SkeletonCard rows={2} />
          ) : settingsQuery.isError ? (
            <ErrorState
              message={userMessage(settingsQuery.error)}
              requestId={requestIdOf(settingsQuery.error)}
              onRetry={() => {
                void settingsQuery.refetch()
              }}
            />
          ) : settings.length === 0 ? (
            <EmptyState
              title={copy.emptyTitle}
              description={copy.emptyDescription}
            />
          ) : (
            <Table
              ariaLabel={copy.tableLabel}
              columns={columns}
              rows={settings}
              getRowKey={(row) => row.key}
            />
          )}
        </div>
      </Card>

      <Dialog
        open={editing !== null}
        onClose={() => {
          if (!mutation.isPending) setEditing(null)
        }}
        title={copy.editDialogTitle}
        description={copy.editDialogDescription}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setEditing(null)}
              disabled={mutation.isPending}
            >
              {en.common.cancel}
            </Button>
            <Button loading={mutation.isPending} onClick={handleSave}>
              {mutation.isPending ? copy.saving : copy.saveButton}
            </Button>
          </>
        }
      >
        {editing ? (
          <div className="admin-form">
            <dl className="admin-dialog-summary">
              <div>
                <dt>Key</dt>
                <dd className="mono">{editing.key}</dd>
              </div>
              <div>
                <dt>Type</dt>
                <dd>{editing.type}</dd>
              </div>
            </dl>

            {editing.type === 'boolean' ? (
              <label className="admin-checkbox">
                <input
                  type="checkbox"
                  checked={boolValue}
                  onChange={(event) => setBoolValue(event.target.checked)}
                />
                <span>{boolValue ? copy.boolTrue : copy.boolFalse}</span>
              </label>
            ) : (
              <Field
                label={copy.valueLabel}
                hint={editing.description}
                error={valueError ?? undefined}
                value={rawValue}
                inputMode={
                  editing.type === 'integer' || editing.type === 'number'
                    ? 'decimal'
                    : 'text'
                }
                onChange={(event) => {
                  setRawValue(event.target.value)
                  setValueError(null)
                }}
              />
            )}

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
        ) : null}
      </Dialog>
    </>
  )
}
