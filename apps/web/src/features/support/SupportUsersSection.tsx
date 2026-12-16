import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Dialog } from '../../components/Dialog'
import { EmptyState } from '../../components/EmptyState'
import { ErrorState } from '../../components/ErrorState'
import { Field } from '../../components/Field'
import { ReferenceId, StatusBanner } from '../../components/Financial'
import { SearchIcon } from '../../components/Icons'
import { PagePagination } from '../../components/Pagination'
import { SkeletonCard } from '../../components/Skeleton'
import { Table } from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { Tag } from '../../components/Tag'
import { Toast } from '../../components/Toast'
import { fieldErrorsMap, requestIdOf, userMessage } from '../../api/errors'
import type { User } from '../../api/types'
import { en } from '../../i18n/en'
import { useUrlPagination } from '../../lib/pagination'
import { formatPaymentDate } from '../payments/format'
import { blockUser, unblockUser } from './api'
import type { SupportUserStatus } from './api'
import { maskPhone } from './mask'
import { supportKeys, useSupportUsersQuery } from './queries'

const strings = en.pages.support
const copy = strings.users

type UserDialogAction = { type: 'block' | 'unblock'; user: User }

export function SupportUsersSection() {
  const queryClient = useQueryClient()
  const reasonFieldId = useId()
  const reasonErrorId = `${reasonFieldId}-error`

  const { page, limit, setPage, setFilters, getFilter } = useUrlPagination()
  const activeQuery = getFilter('q')
  const rawStatus = getFilter('status')
  const status: SupportUserStatus | undefined =
    rawStatus === 'active' || rawStatus === 'blocked' ? rawStatus : undefined

  const [draftQuery, setDraftQuery] = useState(activeQuery)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [dialogState, setDialogState] = useState<UserDialogAction | null>(null)
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState<string | null>(null)
  const [dialogError, setDialogError] = useState<unknown>(null)
  const [toast, setToast] = useState<string | null>(null)

  const hasValidQuery = activeQuery.trim().length >= 3
  const usersQuery = useSupportUsersQuery(
    { q: activeQuery.trim(), page, limit, status },
    hasValidQuery,
  )

  const mutation = useMutation({
    mutationFn: (input: {
      action: 'block' | 'unblock'
      userId: string
      reason: string
    }) =>
      input.action === 'block'
        ? blockUser(input.userId, input.reason)
        : unblockUser(input.userId),
    onSuccess: async (updatedUser, input) => {
      const targetUser = updatedUser ?? dialogState?.user
      const name = targetUser?.name ?? targetUser?.id ?? input.userId
      const masked = maskPhone(targetUser?.phone)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: supportKeys.usersAll }),
        queryClient.invalidateQueries({ queryKey: supportKeys.all }),
      ])
      setToast(
        input.action === 'block'
          ? strings.blockedResult(name, masked)
          : strings.unblockedResult(name, masked || input.userId),
      )
      setDialogState(null)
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

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = draftQuery.trim()
    if (trimmed.length < 3) {
      setSearchError(copy.queryTooShort)
      return
    }
    setSearchError(null)
    setFilters({ q: trimmed, status })
  }

  const openActionDialog = (action: UserDialogAction) => {
    setDialogState(action)
    setReason('')
    setReasonError(null)
    setDialogError(null)
    setToast(null)
  }

  const closeDialog = () => {
    if (mutation.isPending) return
    setDialogState(null)
    setReason('')
    setReasonError(null)
    setDialogError(null)
  }

  const confirmDialogAction = () => {
    if (!dialogState || mutation.isPending) return
    setDialogError(null)
    const trimmedReason = reason.trim()

    if (
      dialogState.type === 'block' &&
      (trimmedReason.length < 3 || trimmedReason.length > 500)
    ) {
      setReasonError(copy.reasonLengthError)
      return
    }

    mutation.mutate({
      action: dialogState.type,
      userId: dialogState.user.id ?? '',
      reason: trimmedReason,
    })
  }

  const users = usersQuery.data?.data ?? []
  const pagination = usersQuery.data?.pagination

  const columns: TableColumn<User>[] = [
    {
      key: 'user',
      header: copy.columns.user,
      render: (row) => (
        <div>
          <p className="support-cell-primary">{row.name ?? row.id ?? '—'}</p>
          {row.email ? (
            <p className="support-cell-meta">{row.email}</p>
          ) : null}
          {row.id ? (
            <p className="support-cell-meta mono-sm">{row.id}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'role',
      header: copy.columns.role,
      render: (row) => (
        <Tag tone="blue" hideDefaultIcon>
          {row.role ? en.auth.role[row.role] : strings.unknownValue}
        </Tag>
      ),
    },
    {
      key: 'phone',
      header: copy.columns.phone,
      render: (row) => (
        <span className="mono">{maskPhone(row.phone) || '—'}</span>
      ),
    },
    {
      key: 'verification',
      header: copy.columns.verification,
      render: (row) =>
        row.verificationLevel ? (
          <Tag tone={row.verificationLevel === 'verified' ? 'green' : 'gray'}>
            {copy.verification[row.verificationLevel]}
          </Tag>
        ) : (
          '—'
        ),
    },
    {
      key: 'status',
      header: copy.columns.status,
      render: (row) => (
        <Tag tone={row.status === 'blocked' ? 'red' : 'green'}>
          {row.status ? copy.status[row.status] : strings.unknownValue}
        </Tag>
      ),
    },
    {
      key: 'createdAt',
      header: copy.columns.joined,
      numeric: true,
      render: (row) => (
        <span className="tabular">{formatPaymentDate(row.createdAt)}</span>
      ),
    },
    {
      key: 'actions',
      header: copy.columns.actions,
      render: (row) => (
        <div className="support-row-actions">
          {row.status === 'blocked' ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => openActionDialog({ type: 'unblock', user: row })}
            >
              {copy.unblockAction}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="danger"
              onClick={() => openActionDialog({ type: 'block', user: row })}
            >
              {copy.blockAction}
            </Button>
          )}
          {row.role === 'customer' && row.id ? (
            <Link
              className="btn btn--ghost btn--sm"
              to={`/support/payments?customerId=${encodeURIComponent(row.id)}`}
            >
              {copy.inspectPayments}
            </Link>
          ) : null}
        </div>
      ),
    },
  ]

  const dialogRequestId = dialogError ? requestIdOf(dialogError) : ''
  const dialogUser = dialogState?.user
  const dialogMaskedPhone = maskPhone(dialogUser?.phone)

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
        <form className="support-toolbar" onSubmit={handleSearchSubmit} noValidate>
          <div className="support-toolbar__field">
            <Field
              label={copy.queryLabel}
              placeholder={copy.queryPlaceholder}
              hint={copy.queryHint}
              error={searchError ?? undefined}
              leadingIcon={<SearchIcon size={16} />}
              value={draftQuery}
              onChange={(event) => {
                setDraftQuery(event.target.value)
                setSearchError(null)
              }}
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          <div className="field">
            <label className="field__label" htmlFor="support-users-status">
              {copy.statusLabel}
            </label>
            <select
              id="support-users-status"
              className="field__input support-toolbar__select"
              value={status ?? ''}
              onChange={(event) => {
                const value = event.target.value as SupportUserStatus | ''
                if (draftQuery.trim().length >= 3) {
                  setFilters({
                    q: draftQuery.trim(),
                    status: value || undefined,
                  })
                } else {
                  setFilters({ status: value || undefined })
                }
              }}
            >
              <option value="">{copy.allStatuses}</option>
              <option value="active">{copy.status.active}</option>
              <option value="blocked">{copy.status.blocked}</option>
            </select>
          </div>

          <div className="support-toolbar__actions">
            <Button type="submit" loading={usersQuery.isFetching}>
              {usersQuery.isFetching ? copy.searching : copy.searchButton}
            </Button>
          </div>
        </form>

        {!hasValidQuery ? (
          <EmptyState
            icon={<SearchIcon size={20} />}
            title={copy.promptTitle}
            description={copy.promptDescription}
          />
        ) : usersQuery.isPending ? (
          <SkeletonCard rows={3} />
        ) : usersQuery.isError && !usersQuery.data ? (
          <ErrorState
            message={userMessage(usersQuery.error)}
            requestId={requestIdOf(usersQuery.error)}
            onRetry={() => {
              void usersQuery.refetch()
            }}
          />
        ) : users.length === 0 ? (
          <EmptyState
            icon={<SearchIcon size={20} />}
            title={copy.emptyTitle}
            description={copy.emptyDescription}
          />
        ) : (
          <Table
            ariaLabel={copy.tableLabel}
            columns={columns}
            rows={users}
            getRowKey={(row, index) => row.id ?? `support-user-${index}`}
            footer={
              <PagePagination
                pagination={pagination}
                loading={usersQuery.isFetching}
                onPageChange={setPage}
              />
            }
          />
        )}
      </Card>

      <Dialog
        open={dialogState !== null}
        onClose={closeDialog}
        title={
          dialogState?.type === 'block'
            ? copy.blockDialogTitle
            : copy.unblockDialogTitle
        }
        description={
          dialogState?.type === 'block'
            ? copy.blockDialogDescription
            : copy.unblockDialogDescription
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
              variant={dialogState?.type === 'block' ? 'danger' : 'primary'}
              loading={mutation.isPending}
              onClick={confirmDialogAction}
            >
              {dialogState?.type === 'block'
                ? strings.confirmBlockButton
                : strings.confirmUnblockButton}
            </Button>
          </>
        }
      >
        {dialogUser ? (
          <dl className="support-dialog-summary">
            <div>
              <dt>{copy.columns.user}</dt>
              <dd>{dialogUser.name ?? '—'}</dd>
            </div>
            <div>
              <dt>{copy.columns.phone}</dt>
              <dd className="mono">{dialogMaskedPhone || '—'}</dd>
            </div>
            {dialogUser.id ? (
              <div>
                <dt>{strings.userIdLabel}</dt>
                <dd>
                  <ReferenceId value={dialogUser.id} />
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}

        {dialogState?.type === 'block' ? (
          <div className="field">
            <label className="field__label" htmlFor={reasonFieldId}>
              {strings.reasonLabel}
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
