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
import { CustomersIcon, SearchIcon } from '../../components/Icons'
import { PagePagination } from '../../components/Pagination'
import { SkeletonCard } from '../../components/Skeleton'
import { Table } from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { Tag } from '../../components/Tag'
import { Toast } from '../../components/Toast'
import { fieldErrorsMap, requestIdOf, userMessage } from '../../api/errors'
import type { User, UserRole } from '../../api/types'
import { en } from '../../i18n/en'
import { useUrlPagination } from '../../lib/pagination'
import { formatPaymentDate } from '../payments/format'
import { maskPhone } from '../support/mask'
import { createStaffUser, setUserVerification } from './api'
import type { AdminUserStatus, VerificationLevel } from './api'
import { adminKeys, useAdminUsersQuery } from './queries'

const copy = en.pages.admin.users
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type StaffRole = 'agent' | 'support' | 'admin'

export function AdminUsersSection() {
  const queryClient = useQueryClient()
  const { page, limit, setPage, setFilters, getFilter } = useUrlPagination()

  const activeQ = getFilter('q')
  const rawRole = getFilter('role')
  const activeRole =
    rawRole === 'customer' ||
    rawRole === 'agent' ||
    rawRole === 'support' ||
    rawRole === 'admin'
      ? (rawRole as UserRole)
      : undefined
  const rawStatus = getFilter('status')
  const activeStatus =
    rawStatus === 'active' || rawStatus === 'blocked'
      ? (rawStatus as AdminUserStatus)
      : undefined

  const [qDraft, setQDraft] = useState(activeQ)
  const [roleDraft, setRoleDraft] = useState<'' | UserRole>(activeRole ?? '')
  const [statusDraft, setStatusDraft] = useState<'' | AdminUserStatus>(
    activeStatus ?? '',
  )
  const [toast, setToast] = useState<string | null>(null)

  const [createOpen, setCreateOpen] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [staffRole, setStaffRole] = useState<StaffRole>('agent')
  const [staffErrors, setStaffErrors] = useState<Record<string, string>>({})
  const [staffApiError, setStaffApiError] = useState<unknown>(null)

  const [verifyTarget, setVerifyTarget] = useState<{
    user: User
    nextLevel: VerificationLevel
  } | null>(null)
  const [verifyApiError, setVerifyApiError] = useState<unknown>(null)

  const usersQuery = useAdminUsersQuery({
    page,
    limit,
    q: activeQ || undefined,
    role: activeRole,
    status: activeStatus,
  })

  const createStaffMutation = useMutation({
    mutationFn: createStaffUser,
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.usersAll })
      setToast(
        copy.staffCreatedToast(
          created.name ?? created.email ?? identifier.trim(),
        ),
      )
      setCreateOpen(false)
      setName('')
      setEmail('')
      setPhone('')
      setIdentifier('')
      setPassword('')
      setStaffRole('agent')
      setStaffErrors({})
      setStaffApiError(null)
    },
    onError: (error) => {
      const serverFields = fieldErrorsMap(error)
      if (Object.keys(serverFields).length > 0) {
        setStaffErrors((prev) => ({ ...prev, ...serverFields }))
      }
      setStaffApiError(error)
    },
  })

  const verifyMutation = useMutation({
    mutationFn: (input: { userId: string; level: VerificationLevel }) =>
      setUserVerification(input.userId, input.level),
    onSuccess: async (updated, input) => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.usersAll })
      setToast(
        copy.verifiedToast(
          updated.name ?? updated.id ?? input.userId,
          copy.verification[input.level],
        ),
      )
      setVerifyTarget(null)
      setVerifyApiError(null)
    },
    onError: (error) => {
      setVerifyApiError(error)
    },
  })

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFilters({
      q: qDraft.trim() || undefined,
      role: roleDraft || undefined,
      status: statusDraft || undefined,
    })
  }

  const clearFilters = () => {
    setQDraft('')
    setRoleDraft('')
    setStatusDraft('')
    setFilters({ q: undefined, role: undefined, status: undefined })
  }

  const submitStaff = () => {
    if (createStaffMutation.isPending) return
    setStaffApiError(null)
    const nextErrors: Record<string, string> = {}

    if (!name.trim()) nextErrors.name = copy.nameError
    if (!EMAIL_PATTERN.test(email.trim())) nextErrors.email = copy.emailError
    if (phone.trim().length < 7) nextErrors.phone = copy.phoneError
    if (!identifier.trim()) nextErrors.identifier = copy.identifierError
    if (password.length < 8) nextErrors.password = copy.passwordError

    setStaffErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    createStaffMutation.mutate({
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      identifier: identifier.trim(),
      password,
      role: staffRole,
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
          <p className="admin-billerCell__name">{row.name ?? row.id ?? '—'}</p>
          {row.email ? <p className="admin-row__meta">{row.email}</p> : null}
          {row.id ? (
            <p className="admin-row__meta mono-sm">{row.id}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'role',
      header: copy.columns.role,
      render: (row) => (
        <Tag tone="blue" hideDefaultIcon>
          {row.role ? en.auth.role[row.role] : '—'}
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
          {row.status ? copy[row.status] : '—'}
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
      align: 'end',
      render: (row) => {
        const nextLevel: VerificationLevel =
          row.verificationLevel === 'verified' ? 'basic' : 'verified'
        return (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setToast(null)
              setVerifyApiError(null)
              setVerifyTarget({ user: row, nextLevel })
            }}
          >
            {nextLevel === 'verified'
              ? copy.verifyButton
              : copy.downgradeButton}
          </Button>
        )
      },
    },
  ]

  const staffErrorRequestId = staffApiError ? requestIdOf(staffApiError) : ''
  const verifyErrorRequestId = verifyApiError ? requestIdOf(verifyApiError) : ''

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
          <form className="admin-toolbar" onSubmit={applyFilters} noValidate>
            <div className="admin-toolbar__field">
              <Field
                label={copy.searchLabel}
                placeholder={copy.searchPlaceholder}
                leadingIcon={<SearchIcon size={16} />}
                value={qDraft}
                onChange={(event) => setQDraft(event.target.value)}
              />
            </div>

            <div className="field">
              <label className="field__label" htmlFor="admin-users-role">
                {copy.roleLabel}
              </label>
              <select
                id="admin-users-role"
                className="field__input admin-toolbar__select"
                value={roleDraft}
                onChange={(event) =>
                  setRoleDraft(event.target.value as '' | UserRole)
                }
              >
                <option value="">{copy.allRoles}</option>
                <option value="customer">{en.auth.role.customer}</option>
                <option value="agent">{en.auth.role.agent}</option>
                <option value="support">{en.auth.role.support}</option>
                <option value="admin">{en.auth.role.admin}</option>
              </select>
            </div>

            <div className="field">
              <label className="field__label" htmlFor="admin-users-status">
                {copy.statusLabel}
              </label>
              <select
                id="admin-users-status"
                className="field__input admin-toolbar__select"
                value={statusDraft}
                onChange={(event) =>
                  setStatusDraft(event.target.value as '' | AdminUserStatus)
                }
              >
                <option value="">{copy.allStatuses}</option>
                <option value="active">{copy.active}</option>
                <option value="blocked">{copy.blocked}</option>
              </select>
            </div>

            <div className="admin-toolbar__actions">
              <Button type="submit" variant="secondary">
                {copy.applyFilters}
              </Button>
              <Button type="button" variant="ghost" onClick={clearFilters}>
                {copy.clearFilters}
              </Button>
            </div>
          </form>

          <Button
            onClick={() => {
              setToast(null)
              setStaffErrors({})
              setStaffApiError(null)
              setCreateOpen(true)
            }}
          >
            {copy.createStaff}
          </Button>
        </div>

        {usersQuery.isPending ? (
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
            icon={<CustomersIcon size={20} />}
            title={copy.emptyTitle}
            description={copy.emptyDescription}
          />
        ) : (
          <Table
            ariaLabel={copy.tableLabel}
            columns={columns}
            rows={users}
            getRowKey={(row, index) => row.id ?? `admin-user-${index}`}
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
        open={createOpen}
        onClose={() => {
          if (!createStaffMutation.isPending) setCreateOpen(false)
        }}
        title={copy.createDialogTitle}
        description={copy.createDialogDescription}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setCreateOpen(false)}
              disabled={createStaffMutation.isPending}
            >
              {en.common.cancel}
            </Button>
            <Button
              loading={createStaffMutation.isPending}
              onClick={submitStaff}
            >
              {createStaffMutation.isPending
                ? copy.creatingStaff
                : copy.submitStaff}
            </Button>
          </>
        }
      >
        <div className="admin-form">
          <div className="admin-form-grid">
            <Field
              label={copy.nameLabel}
              value={name}
              error={staffErrors.name}
              onChange={(event) => {
                setName(event.target.value)
                setStaffErrors((prev) => ({ ...prev, name: '' }))
              }}
            />
            <Field
              label={copy.identifierLabel}
              value={identifier}
              error={staffErrors.identifier}
              onChange={(event) => {
                setIdentifier(event.target.value)
                setStaffErrors((prev) => ({ ...prev, identifier: '' }))
              }}
              placeholder="AGENT-2002"
            />
            <Field
              label={copy.emailLabel}
              type="email"
              value={email}
              error={staffErrors.email}
              onChange={(event) => {
                setEmail(event.target.value)
                setStaffErrors((prev) => ({ ...prev, email: '' }))
              }}
            />
            <Field
              label={copy.phoneLabel}
              value={phone}
              error={staffErrors.phone}
              onChange={(event) => {
                setPhone(event.target.value)
                setStaffErrors((prev) => ({ ...prev, phone: '' }))
              }}
              placeholder="+201012345679"
            />
            <Field
              label={copy.passwordLabel}
              type="password"
              value={password}
              error={staffErrors.password}
              onChange={(event) => {
                setPassword(event.target.value)
                setStaffErrors((prev) => ({ ...prev, password: '' }))
              }}
            />
            <div className="field">
              <label className="field__label" htmlFor="staff-role-select">
                {copy.roleSelectLabel}
              </label>
              <select
                id="staff-role-select"
                className="field__input"
                value={staffRole}
                onChange={(event) =>
                  setStaffRole(event.target.value as StaffRole)
                }
              >
                <option value="agent">{en.auth.role.agent}</option>
                <option value="support">{en.auth.role.support}</option>
                <option value="admin">{en.auth.role.admin}</option>
              </select>
            </div>
          </div>

          {staffApiError ? (
            <StatusBanner
              tone="error"
              role="alert"
              title={userMessage(staffApiError)}
              description={
                staffErrorRequestId
                  ? `${en.errors.requestIdLabel}: ${staffErrorRequestId}`
                  : undefined
              }
            />
          ) : null}
        </div>
      </Dialog>

      <Dialog
        open={verifyTarget !== null}
        onClose={() => {
          if (!verifyMutation.isPending) setVerifyTarget(null)
        }}
        title={copy.verifyDialogTitle}
        description={copy.verifyDialogDescription}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setVerifyTarget(null)}
              disabled={verifyMutation.isPending}
            >
              {en.common.cancel}
            </Button>
            <Button
              loading={verifyMutation.isPending}
              onClick={() => {
                if (!verifyTarget) return
                verifyMutation.mutate({
                  userId: verifyTarget.user.id ?? '',
                  level: verifyTarget.nextLevel,
                })
              }}
            >
              {verifyMutation.isPending
                ? copy.updatingVerification
                : copy.confirmVerify}
            </Button>
          </>
        }
      >
        {verifyTarget ? (
          <dl className="admin-dialog-summary">
            <div>
              <dt>{copy.columns.user}</dt>
              <dd>{verifyTarget.user.name ?? '—'}</dd>
            </div>
            <div>
              <dt>{copy.columns.verification}</dt>
              <dd>{copy.verification[verifyTarget.nextLevel]}</dd>
            </div>
            {verifyTarget.user.id ? (
              <div>
                <dt>User ID</dt>
                <dd>
                  <ReferenceId value={verifyTarget.user.id} />
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}

        {verifyApiError ? (
          <StatusBanner
            tone="error"
            role="alert"
            title={userMessage(verifyApiError)}
            description={
              verifyErrorRequestId
                ? `${en.errors.requestIdLabel}: ${verifyErrorRequestId}`
                : undefined
            }
          />
        ) : null}
      </Dialog>
    </>
  )
}
