import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Field } from '../../components/Field'
import { ShieldIcon } from '../../components/Icons'
import { Toast } from '../../components/Toast'
import type { ToastTone } from '../../components/Toast'
import { fieldErrorsMap, requestIdOf, userMessage } from '../../api/errors'
import type { User } from '../../api/types'
import { en } from '../../i18n/en'
import { blockUser, unblockUser } from './api'
import { maskPhone } from './mask'

const strings = en.pages.support

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Action = 'block' | 'unblock'

interface ActionInput {
  action: Action
  userId: string
  reason: string
}

interface Notice {
  tone: ToastTone
  message: string
}

export function AccountActions() {
  const [userId, setUserId] = useState('')
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<{ userId?: string; reason?: string }>({})
  const [confirm, setConfirm] = useState<Action | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)

  const mutation = useMutation({
    mutationFn: (input: ActionInput) =>
      input.action === 'block'
        ? blockUser(input.userId, input.reason)
        : unblockUser(input.userId),
    onSuccess: (user: User, input) => {
      const label = user.name ?? user.id ?? input.userId
      const phone = maskPhone(user.phone)
      setNotice({
        tone: 'success',
        message:
          input.action === 'block'
            ? strings.blockedResult(label, phone)
            : strings.unblockedResult(label, phone || input.userId),
      })
      setConfirm(null)
      if (input.action === 'block') {
        setReason('')
      }
    },
    onError: (error) => {
      const serverFields = fieldErrorsMap(error)
      if (serverFields.reason) {
        setErrors((current) => ({ ...current, reason: serverFields.reason }))
      }
      const id = requestIdOf(error)
      const message = userMessage(error)
      setNotice({
        tone: 'danger',
        message: id ? `${message} (${en.errors.requestIdLabel}: ${id})` : message,
      })
    },
  })

  const changeUserId = (value: string) => {
    setUserId(value)
    setConfirm(null)
    setErrors((current) => ({ ...current, userId: undefined }))
  }

  const changeReason = (value: string) => {
    setReason(value)
    setConfirm(null)
    setErrors((current) => ({ ...current, reason: undefined }))
  }

  const start = (action: Action) => {
    const next: { userId?: string; reason?: string } = {}
    const id = userId.trim()
    if (!id) {
      next.userId = strings.userIdRequired
    } else if (!UUID_PATTERN.test(id)) {
      next.userId = strings.userIdInvalid
    }
    if (action === 'block' && reason.trim().length < 3) {
      next.reason = strings.reasonRequired
    }

    setErrors(next)
    if (Object.keys(next).length > 0) {
      setConfirm(null)
      return
    }

    setNotice(null)
    setConfirm(action)
  }

  const confirmAction = () => {
    if (!confirm) return
    mutation.mutate({
      action: confirm,
      userId: userId.trim(),
      reason: reason.trim(),
    })
  }

  return (
    <Card variant="action" className="support-actions">
      <section aria-labelledby="support-actions">
        <div className="support-actions__header">
          <span className="support-actions__icon" aria-hidden="true">
            <ShieldIcon size={18} />
          </span>
          <div>
            <h2 className="support-heading" id="support-actions">
              {strings.actionsTitle}
            </h2>
            <p className="support-note">{strings.actionsDescription}</p>
          </div>
        </div>

        {notice ? (
          <div className="support-notice">
            <Toast
              tone={notice.tone}
              message={notice.message}
              onDismiss={() => setNotice(null)}
            />
          </div>
        ) : null}

        <form
          className="support-form"
          onSubmit={(event) => {
            event.preventDefault()
            start('block')
          }}
        >
          <Field
            label={strings.userIdLabel}
            hint={strings.userIdHint}
            value={userId}
            error={errors.userId}
            onChange={(event) => changeUserId(event.target.value)}
            placeholder="11111111-1111-4111-8111-111111111111"
            autoComplete="off"
          />
          <Field
            label={strings.reasonLabel}
            hint={strings.reasonHint}
            value={reason}
            error={errors.reason}
            onChange={(event) => changeReason(event.target.value)}
            maxLength={500}
          />

          {confirm ? (
            <div
              className="support-confirm"
              role="group"
              aria-label={strings.confirmLabel}
            >
              <p className="support-confirm__title">
                {confirm === 'block'
                  ? strings.confirmBlock(userId.trim())
                  : strings.confirmUnblock(userId.trim())}
              </p>
              {confirm === 'block' ? (
                <p className="support-note">{reason.trim()}</p>
              ) : null}
              <div className="support-confirm__buttons">
                <Button
                  variant={confirm === 'block' ? 'danger' : 'primary'}
                  loading={mutation.isPending}
                  onClick={confirmAction}
                >
                  {confirm === 'block'
                    ? strings.confirmBlockButton
                    : strings.confirmUnblockButton}
                </Button>
                <Button
                  variant="secondary"
                  disabled={mutation.isPending}
                  onClick={() => setConfirm(null)}
                >
                  {en.common.cancel}
                </Button>
              </div>
            </div>
          ) : (
            <div className="support-form__actions">
              <Button variant="danger" type="submit">
                {strings.block}
              </Button>
              <Button variant="secondary" onClick={() => start('unblock')}>
                {strings.unblock}
              </Button>
            </div>
          )}
        </form>
      </section>
    </Card>
  )
}
