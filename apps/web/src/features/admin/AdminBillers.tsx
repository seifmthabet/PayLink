import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { ErrorState } from '../../components/ErrorState'
import { SkeletonCard } from '../../components/Skeleton'
import { Table } from '../../components/Table'
import { Tag } from '../../components/Tag'
import { Toast } from '../../components/Toast'
import { AppError, userMessage } from '../../api/errors'
import type { Biller } from '../../api/types'
import { en } from '../../i18n/en'
import { disableBiller, updateBiller } from './api'
import { adminKeys, useAdminBillersQuery } from './queries'

const strings = en.pages.admin.billers

interface Pending {
  id: string
  nextActive: boolean
}

export function AdminBillers() {
  const queryClient = useQueryClient()
  const query = useAdminBillersQuery()
  const [pending, setPending] = useState<Pending | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: (input: Pending) =>
      input.nextActive
        ? updateBiller(input.id, { isActive: true })
        : disableBiller(input.id),
    onSuccess: (updated: Biller, input) => {
      queryClient.setQueryData<Biller[]>(
        adminKeys.billers,
        (current) =>
          current?.map((biller) =>
            biller.id === updated.id ? updated : biller,
          ) ?? [updated],
      )
      setPending(null)
      setNotice(
        strings.updated(
          updated.name ?? updated.code ?? input.id,
          input.nextActive,
        ),
      )
    },
  })

  const forbidden =
    query.error instanceof AppError && query.error.status === 403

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

        {mutation.isError ? (
          <p className="admin-error admin-notice" role="alert">
            {userMessage(mutation.error)}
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
              onRetry={() => {
                void query.refetch()
              }}
            />
          </div>
        ) : (query.data ?? []).length === 0 ? (
          <p className="admin-note admin-notice">{strings.empty}</p>
        ) : (
          <div className="admin-table-wrap">
            <Table
              ariaLabel={strings.title}
              rows={query.data ?? []}
              getRowKey={(biller) => biller.id ?? biller.code ?? ''}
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
                          loading={mutation.isPending}
                          onClick={() => mutation.mutate(current)}
                        >
                          {strings.confirm}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={mutation.isPending}
                          onClick={() => setPending(null)}
                        >
                          {en.common.cancel}
                        </Button>
                      </span>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={`${active ? strings.disable : strings.enable} ${
                          biller.name ?? biller.code
                        }`}
                        onClick={() =>
                          setPending({ id: biller.id ?? '', nextActive: !active })
                        }
                      >
                        {active ? strings.disable : strings.enable}
                      </Button>
                    )
                  },
                },
              ]}
            />
          </div>
        )}
      </section>
    </Card>
  )
}
