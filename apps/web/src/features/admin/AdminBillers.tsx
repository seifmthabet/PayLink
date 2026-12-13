import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { ErrorState } from '../../components/ErrorState'
import { Spinner } from '../../components/Spinner'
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
    <section className="admin-section" aria-labelledby="admin-billers">
      <h2 className="admin-heading" id="admin-billers">
        {strings.title}
      </h2>
      <p className="admin-note">{strings.description}</p>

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
        <p className="admin-error" role="alert">
          {userMessage(mutation.error)}
        </p>
      ) : null}

      {query.isPending ? (
        <div className="admin-loading">
          <Spinner size="sm" decorative />
          <p>{en.common.loading}…</p>
        </div>
      ) : query.isError ? (
        <ErrorState
          message={
            forbidden ? strings.forbidden : userMessage(query.error)
          }
          onRetry={() => {
            void query.refetch()
          }}
        />
      ) : (query.data ?? []).length === 0 ? (
        <p className="admin-note">{strings.empty}</p>
      ) : (
        <ul className="admin-list">
          {(query.data ?? []).map((biller) => {
            const active = biller.isActive !== false
            const current =
              pending?.id === biller.id ? pending : null

            return (
              <li className="admin-row" key={biller.id ?? biller.code}>
                <span className="admin-row__main">
                  <span>{biller.name ?? biller.code}</span>
                  <span className="admin-row__meta">{biller.code}</span>
                </span>
                <span className="admin-row__side">
                  <Tag tone={active ? 'green' : 'gray'}>
                    {active ? strings.active : strings.disabled}
                  </Tag>

                  {current ? (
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
                        variant={current.nextActive ? 'primary' : 'danger'}
                        loading={mutation.isPending}
                        onClick={() => mutation.mutate(current)}
                      >
                        {strings.confirm}
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={mutation.isPending}
                        onClick={() => setPending(null)}
                      >
                        {en.common.cancel}
                      </Button>
                    </span>
                  ) : (
                    <Button
                      variant="ghost"
                      aria-label={`${active ? strings.disable : strings.enable} ${
                        biller.name ?? biller.code
                      }`}
                      onClick={() =>
                        setPending({ id: biller.id ?? '', nextActive: !active })
                      }
                    >
                      {active ? strings.disable : strings.enable}
                    </Button>
                  )}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
