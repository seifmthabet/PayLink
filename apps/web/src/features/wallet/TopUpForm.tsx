import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Field } from '../../components/Field'
import { XCircleIcon } from '../../components/Icons'
import { userMessage } from '../../api/errors'
import { en } from '../../i18n/en'
import { useIdempotencyKey } from '../../lib/idempotency'
import { isValidAmount, normalize } from '../../lib/money'
import { createTopUp } from './api'
import { walletKeys } from './queries'

const strings = en.pages.wallet

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

interface TopUpFormProps {
  onCancel: () => void
  onSuccess: () => void
}

interface FormErrors {
  amount?: string
  customerId?: string
}

interface TopUpValues {
  amount: string
  customerId: string
}

export function TopUpForm({ onCancel, onSuccess }: TopUpFormProps) {
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [errors, setErrors] = useState<FormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const { key, regenerate } = useIdempotencyKey()

  const mutation = useMutation({
    mutationFn: (values: TopUpValues) =>
      createTopUp(
        {
          amount: values.amount,
          method: 'agent_cash',
          customerId: values.customerId,
        },
        key,
      ),
    onSuccess: async () => {
      regenerate()
      setAmount('')
      setCustomerId('')
      await queryClient.invalidateQueries({ queryKey: walletKeys.all })
      onSuccess()
    },
    onError: (error) => {
      setFormError(userMessage(error))
    },
  })

  const pending = mutation.isPending

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !pending) {
        onCancel()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onCancel, pending])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)

    const nextErrors: FormErrors = {}
    const trimmedAmount = amount.trim()
    const trimmedCustomerId = customerId.trim()

    if (!isValidAmount(trimmedAmount)) {
      nextErrors.amount = strings.amountError
    }
    if (!UUID_PATTERN.test(trimmedCustomerId)) {
      nextErrors.customerId = strings.customerIdError
    }

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      return
    }

    mutation.mutate({
      amount: normalize(trimmedAmount),
      customerId: trimmedCustomerId,
    })
  }

  return (
    <section aria-labelledby="wallet-topup-heading">
      <Card variant="action" className="wallet-topup-card">
        <form className="wallet-form" onSubmit={handleSubmit} noValidate>
          <div className="wallet-form__intro">
            <h2 className="wallet-form__heading" id="wallet-topup-heading">
              {strings.topUpTitle}
            </h2>
            <p className="wallet-form__description">
              {strings.topUpDescription}
            </p>
          </div>

          <div className="wallet-method-pill">
            <span className="wallet-method-pill__title">{strings.agentCash}</span>
            <span className="wallet-method-pill__hint">
              {strings.agentCashHint}
            </span>
          </div>

          {formError ? (
            <p className="form-error" role="alert">
              <span className="form-error__icon" aria-hidden="true">
                <XCircleIcon size={16} />
              </span>
              <span>{formError}</span>
            </p>
          ) : null}

          <div className="wallet-form__fields">
            <Field
              label={strings.amount}
              hint={strings.amountHint}
              error={errors.amount}
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value)
                setErrors((current) => ({ ...current, amount: undefined }))
              }}
              inputMode="decimal"
              autoComplete="off"
              autoFocus
              disabled={pending}
            />

            <Field
              label={strings.customerId}
              hint={strings.customerIdHint}
              error={errors.customerId}
              value={customerId}
              onChange={(event) => {
                setCustomerId(event.target.value)
                setErrors((current) => ({
                  ...current,
                  customerId: undefined,
                }))
              }}
              autoComplete="off"
              spellCheck={false}
              disabled={pending}
            />
          </div>

          <div className="wallet-form__actions">
            <Button type="submit" loading={pending}>
              {pending ? strings.submitting : strings.submit}
            </Button>
            <Button variant="secondary" onClick={onCancel} disabled={pending}>
              {strings.cancel}
            </Button>
          </div>
        </form>
      </Card>
    </section>
  )
}
