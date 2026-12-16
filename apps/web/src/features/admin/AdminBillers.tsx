import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Dialog } from '../../components/Dialog'
import { ErrorState } from '../../components/ErrorState'
import { Field } from '../../components/Field'
import { AmountDisplay, StatusBanner } from '../../components/Financial'
import { PagePagination } from '../../components/Pagination'
import { SkeletonCard } from '../../components/Skeleton'
import { Table } from '../../components/Table'
import { Tag } from '../../components/Tag'
import { Toast } from '../../components/Toast'
import {
  AppError,
  fieldErrorsMap,
  requestIdOf,
  userMessage,
} from '../../api/errors'
import type { AdminBillerPage, Biller, BillerService } from '../../api/types'
import { en } from '../../i18n/en'
import { DEFAULT_LIMIT } from '../../lib/pagination'
import { AdminServiceDialog } from './AdminServiceDialog'
import {
  createBiller,
  disableBiller,
  enableBiller,
  updateBiller,
} from './api'
import type { AdminBillerStatus } from './api'
import {
  adminKeys,
  useAdminBillerQuery,
  useAdminBillersQuery,
} from './queries'

const strings = en.pages.admin.billers

interface PendingToggle {
  id: string
  nextActive: boolean
}

type BillerDialogState =
  | { mode: 'create' }
  | { mode: 'edit'; biller: Biller }
  | null

type ServiceDialogState =
  | { mode: 'create' }
  | { mode: 'edit'; service: BillerService }
  | null

export function AdminBillers() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<AdminBillerStatus>('all')
  const query = useAdminBillersQuery(page, DEFAULT_LIMIT, status)
  const [pending, setPending] = useState<PendingToggle | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [billerDialog, setBillerDialog] = useState<BillerDialogState>(null)
  const [billerCode, setBillerCode] = useState('')
  const [billerName, setBillerName] = useState('')
  const [billerDescription, setBillerDescription] = useState('')
  const [billerActive, setBillerActive] = useState(true)
  const [billerErrors, setBillerErrors] = useState<Record<string, string>>({})
  const [billerApiError, setBillerApiError] = useState<unknown>(null)

  const [selectedBillerId, setSelectedBillerId] = useState<string>('')
  const billerDetailQuery = useAdminBillerQuery(selectedBillerId)
  const [serviceDialog, setServiceDialog] = useState<ServiceDialogState>(null)

  const toggleMutation = useMutation({
    mutationFn: (input: PendingToggle) =>
      input.nextActive ? enableBiller(input.id) : disableBiller(input.id),
    onSuccess: async (updated: Biller, input) => {
      queryClient.setQueryData<AdminBillerPage>(
        adminKeys.billersPage(page, DEFAULT_LIMIT, status),
        (current) =>
          current
            ? {
                ...current,
                data: (current.data ?? []).map((biller) =>
                  biller.id === updated.id ? updated : biller,
                ),
              }
            : current,
      )
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.billers }),
        ...(updated.id
          ? [
              queryClient.invalidateQueries({
                queryKey: adminKeys.billerDetail(updated.id),
              }),
            ]
          : []),
      ])
      setPending(null)
      setNotice(
        strings.updated(
          updated.name ?? updated.code ?? input.id,
          input.nextActive,
        ),
      )
    },
  })

  const saveBillerMutation = useMutation({
    mutationFn: () => {
      if (billerDialog?.mode === 'edit' && billerDialog.biller.id) {
        return updateBiller(billerDialog.biller.id, {
          name: billerName.trim(),
          description: billerDescription.trim(),
          isActive: billerActive,
        })
      }
      return createBiller({
        code: billerCode.trim().toUpperCase(),
        name: billerName.trim(),
        ...(billerDescription.trim()
          ? { description: billerDescription.trim() }
          : {}),
        isActive: billerActive,
      })
    },
    onSuccess: async (saved) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.billers }),
        ...(saved.id
          ? [
              queryClient.invalidateQueries({
                queryKey: adminKeys.billerDetail(saved.id),
              }),
            ]
          : []),
      ])
      const label = saved.name ?? saved.code ?? billerName.trim()
      setNotice(
        billerDialog?.mode === 'edit'
          ? strings.editedToast(label)
          : strings.createdToast(label),
      )
      setBillerDialog(null)
      setBillerErrors({})
      setBillerApiError(null)
    },
    onError: (error) => {
      const serverFields = fieldErrorsMap(error)
      if (Object.keys(serverFields).length > 0) {
        setBillerErrors((prev) => ({ ...prev, ...serverFields }))
      }
      setBillerApiError(error)
    },
  })

  const openCreateBiller = () => {
    setNotice(null)
    setBillerCode('')
    setBillerName('')
    setBillerDescription('')
    setBillerActive(true)
    setBillerErrors({})
    setBillerApiError(null)
    setBillerDialog({ mode: 'create' })
  }

  const openEditBiller = (biller: Biller) => {
    setNotice(null)
    setBillerCode(biller.code ?? '')
    setBillerName(biller.name ?? '')
    setBillerDescription(biller.description ?? '')
    setBillerActive(biller.isActive !== false)
    setBillerErrors({})
    setBillerApiError(null)
    setBillerDialog({ mode: 'edit', biller })
  }

  const handleSaveBiller = () => {
    if (!billerDialog || saveBillerMutation.isPending) return
    setBillerApiError(null)
    const nextErrors: Record<string, string> = {}

    if (billerDialog.mode === 'create' && billerCode.trim().length < 2) {
      nextErrors.code = strings.codeError
    }
    if (!billerName.trim()) {
      nextErrors.name = strings.nameError
    }

    setBillerErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    saveBillerMutation.mutate()
  }

  const billers = query.data?.data ?? []
  const pagination = query.data?.pagination
  const forbidden =
    query.error instanceof AppError && query.error.status === 403
  const mutationRequestId = requestIdOf(toggleMutation.error)
  const billerDialogRequestId = billerApiError ? requestIdOf(billerApiError) : ''
  const selectedBiller = billerDetailQuery.data

  return (
    <Card variant="elevated">
      <section aria-labelledby="admin-billers">
        <div className="admin-section__head">
          <div>
            <h2 className="admin-heading" id="admin-billers">
              {strings.title}
            </h2>
            <p className="admin-note">{strings.description}</p>
          </div>
          <div className="admin-head-controls">
            <div className="admin-filter">
              <label className="admin-filter__label" htmlFor="admin-biller-status">
                {strings.statusLabel}
              </label>
              <select
                id="admin-biller-status"
                className="field__input admin-filter__select"
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value as AdminBillerStatus)
                  setPage(1)
                  setPending(null)
                }}
              >
                <option value="all">{strings.allStatuses}</option>
                <option value="active">{strings.active}</option>
                <option value="inactive">{strings.disabled}</option>
              </select>
            </div>
            <Button size="sm" onClick={openCreateBiller}>
              {strings.createBiller}
            </Button>
          </div>
        </div>

        {notice ? (
          <div className="admin-notice">
            <Toast
              tone="success"
              message={notice}
              onDismiss={() => setNotice(null)}
            />
          </div>
        ) : null}

        {toggleMutation.isError ? (
          <p className="admin-error admin-notice" role="alert">
            {userMessage(toggleMutation.error)}
            {mutationRequestId
              ? ` (${en.errors.requestIdLabel}: ${mutationRequestId})`
              : ''}
          </p>
        ) : null}

        {query.isPending ? (
          <div className="admin-loading">
            <SkeletonCard rows={2} />
          </div>
        ) : query.isError ? (
          <div className="admin-notice">
            <ErrorState
              message={
                forbidden ? strings.forbidden : userMessage(query.error)
              }
              requestId={requestIdOf(query.error)}
              onRetry={() => {
                void query.refetch()
              }}
            />
          </div>
        ) : billers.length === 0 ? (
          <p className="admin-note admin-notice">{strings.empty}</p>
        ) : (
          <div className="admin-table-wrap">
            <Table
              ariaLabel={strings.title}
              rows={billers}
              getRowKey={(biller) => biller.id ?? biller.code ?? ''}
              footer={
                pagination ? (
                  <PagePagination
                    pagination={pagination}
                    onPageChange={(nextPage) => {
                      setPending(null)
                      setPage(nextPage)
                    }}
                  />
                ) : undefined
              }
              columns={[
                {
                  key: 'biller',
                  header: 'Biller',
                  render: (biller) => (
                    <div className="admin-billerCell">
                      <span className="admin-billerCell__name">
                        {biller.name ?? biller.code}
                      </span>
                      {biller.description ? (
                        <span className="admin-row__meta">
                          {biller.description}
                        </span>
                      ) : null}
                    </div>
                  ),
                },
                {
                  key: 'code',
                  header: 'Code',
                  render: (biller) => (
                    <span className="mono-sm">{biller.code}</span>
                  ),
                },
                {
                  key: 'status',
                  header: 'Status',
                  render: (biller) => {
                    const active = biller.isActive !== false
                    return (
                      <Tag tone={active ? 'green' : 'gray'}>
                        {active ? strings.active : strings.disabled}
                      </Tag>
                    )
                  },
                },
                {
                  key: 'action',
                  header: 'Action',
                  align: 'end',
                  render: (biller) => {
                    const active = biller.isActive !== false
                    const current =
                      pending?.id === biller.id ? pending : null
                    const label = biller.name ?? biller.code ?? ''

                    return current ? (
                      <span
                        className="admin-confirm"
                        role="group"
                        aria-label={strings.confirmLabel}
                      >
                        <span className="admin-row__meta">
                          {current.nextActive
                            ? strings.confirmEnable
                            : strings.confirmDisable}
                        </span>
                        <Button
                          size="sm"
                          variant={current.nextActive ? 'primary' : 'danger'}
                          loading={toggleMutation.isPending}
                          onClick={() => toggleMutation.mutate(current)}
                        >
                          {strings.confirm}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={toggleMutation.isPending}
                          onClick={() => setPending(null)}
                        >
                          {en.common.cancel}
                        </Button>
                      </span>
                    ) : (
                      <div className="admin-row-actions">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${strings.manageServices} ${label}`}
                          onClick={() => {
                            setSelectedBillerId(biller.id ?? '')
                            setServiceDialog(null)
                          }}
                        >
                          {strings.manageServices}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          aria-label={`${strings.editBiller} ${label}`}
                          onClick={() => openEditBiller(biller)}
                        >
                          {strings.editBiller}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          aria-label={`${active ? strings.disable : strings.enable} ${label}`}
                          onClick={() =>
                            setPending({
                              id: biller.id ?? '',
                              nextActive: !active,
                            })
                          }
                        >
                          {active ? strings.disable : strings.enable}
                        </Button>
                      </div>
                    )
                  },
                },
              ]}
            />
          </div>
        )}

        {selectedBillerId ? (
          <div className="admin-services-panel">
            <div className="admin-section__head">
              <div>
                <h3 className="admin-subheading">
                  {strings.servicesPanelTitle(
                    selectedBiller?.name ?? selectedBiller?.code ?? 'biller',
                  )}
                </h3>
                <p className="admin-note">{strings.servicesPanelDescription}</p>
              </div>
              <div className="admin-head-controls">
                <Button
                  size="sm"
                  onClick={() => setServiceDialog({ mode: 'create' })}
                  disabled={billerDetailQuery.isPending}
                >
                  {strings.addService}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedBillerId('')}
                >
                  {strings.closeServices}
                </Button>
              </div>
            </div>

            {billerDetailQuery.isPending ? (
              <div className="admin-loading">
                <SkeletonCard rows={2} />
              </div>
            ) : billerDetailQuery.isError ? (
              <div className="admin-notice">
                <ErrorState
                  message={userMessage(billerDetailQuery.error)}
                  requestId={requestIdOf(billerDetailQuery.error)}
                  onRetry={() => {
                    void billerDetailQuery.refetch()
                  }}
                />
              </div>
            ) : (selectedBiller?.services ?? []).length === 0 ? (
              <p className="admin-note admin-notice">{strings.noServices}</p>
            ) : (
              <div className="admin-table-wrap">
                <Table
                  ariaLabel={strings.servicesPanelTitle(
                    selectedBiller?.name ?? '',
                  )}
                  rows={selectedBiller?.services ?? []}
                  getRowKey={(service, index) =>
                    service.id ?? service.code ?? `service-${index}`
                  }
                  columns={[
                    {
                      key: 'service',
                      header: 'Service',
                      render: (service) => (
                        <div className="admin-billerCell">
                          <span className="admin-billerCell__name">
                            {service.name ?? service.code}
                          </span>
                          <span className="admin-row__meta mono-sm">
                            {service.code}
                          </span>
                        </div>
                      ),
                    },
                    {
                      key: 'mode',
                      header: 'Amount mode & range',
                      render: (service) => (
                        <div>
                          <Tag tone="blue" hideDefaultIcon>
                            {service.amountMode === 'open' ? 'Open' : 'Fixed'}
                          </Tag>
                          <p className="admin-row__meta tabular">
                            <AmountDisplay value={service.minAmount ?? '0.00'} size="sm" />
                            {' – '}
                            <AmountDisplay value={service.maxAmount ?? '0.00'} size="sm" />
                          </p>
                        </div>
                      ),
                    },
                    {
                      key: 'fields',
                      header: 'Input fields',
                      render: (service) => {
                        const inputFields = service.inputFields ?? []
                        return inputFields.length === 0 ? (
                          <span className="admin-row__meta">None</span>
                        ) : (
                          <span className="admin-row__meta mono-sm">
                            {inputFields
                              .map(
                                (field) =>
                                  `${field.name} (${field.type}${field.required ? '*' : ''})`,
                              )
                              .join(', ')}
                          </span>
                        )
                      },
                    },
                    {
                      key: 'status',
                      header: 'Status',
                      render: (service) => (
                        <Tag tone={service.isActive !== false ? 'green' : 'gray'}>
                          {service.isActive !== false
                            ? strings.active
                            : strings.disabled}
                        </Tag>
                      ),
                    },
                    {
                      key: 'actions',
                      header: 'Action',
                      align: 'end',
                      render: (service) => (
                        <Button
                          size="sm"
                          variant="secondary"
                          aria-label={`${strings.editService} ${service.name ?? service.code}`}
                          onClick={() =>
                            setServiceDialog({ mode: 'edit', service })
                          }
                        >
                          {strings.editService}
                        </Button>
                      ),
                    },
                  ]}
                />
              </div>
            )}
          </div>
        ) : null}
      </section>

      <Dialog
        open={billerDialog !== null}
        onClose={() => {
          if (!saveBillerMutation.isPending) setBillerDialog(null)
        }}
        title={
          billerDialog?.mode === 'edit'
            ? strings.editDialogTitle
            : strings.createDialogTitle
        }
        description={
          billerDialog?.mode === 'edit'
            ? strings.editDialogDescription
            : strings.createDialogDescription
        }
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setBillerDialog(null)}
              disabled={saveBillerMutation.isPending}
            >
              {en.common.cancel}
            </Button>
            <Button
              loading={saveBillerMutation.isPending}
              onClick={handleSaveBiller}
            >
              {saveBillerMutation.isPending
                ? strings.savingBiller
                : strings.saveBiller}
            </Button>
          </>
        }
      >
        <div className="admin-form">
          {billerDialog?.mode === 'create' ? (
            <Field
              label={strings.codeLabel}
              hint={strings.codeHint}
              value={billerCode}
              error={billerErrors.code}
              onChange={(event) => {
                setBillerCode(event.target.value)
                setBillerErrors((prev) => ({ ...prev, code: '' }))
              }}
              placeholder="GASCO"
            />
          ) : null}

          <Field
            label={strings.nameLabel}
            value={billerName}
            error={billerErrors.name}
            onChange={(event) => {
              setBillerName(event.target.value)
              setBillerErrors((prev) => ({ ...prev, name: '' }))
            }}
            placeholder="GasCo"
          />

          <Field
            label={strings.descriptionLabel}
            value={billerDescription}
            error={billerErrors.description}
            onChange={(event) => setBillerDescription(event.target.value)}
            placeholder="Natural gas utility bills."
          />

          <label className="admin-checkbox">
            <input
              type="checkbox"
              checked={billerActive}
              onChange={(event) => setBillerActive(event.target.checked)}
            />
            <span>{strings.isActiveLabel}</span>
          </label>

          {billerApiError ? (
            <StatusBanner
              tone="error"
              role="alert"
              title={userMessage(billerApiError)}
              description={
                billerDialogRequestId
                  ? `${en.errors.requestIdLabel}: ${billerDialogRequestId}`
                  : undefined
              }
            />
          ) : null}
        </div>
      </Dialog>

      {selectedBillerId ? (
        <AdminServiceDialog
          open={serviceDialog !== null}
          billerId={selectedBillerId}
          service={serviceDialog?.mode === 'edit' ? serviceDialog.service : null}
          onClose={() => setServiceDialog(null)}
          onSaved={(message) => {
            setServiceDialog(null)
            setNotice(message)
          }}
        />
      ) : null}
    </Card>
  )
}
