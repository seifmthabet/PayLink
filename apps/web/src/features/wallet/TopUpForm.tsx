import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Field } from '../../components/Field'
import { userMessage } from '../../api/errors'
import type { UserRole } from '../../api/types'
import { en } from '../../i18n/en'
import { useIdempotencyKey } from '../../lib/idempotency'
import { isValidAmount, normalize } from '../../lib/money'
import { createTopUp } from './api'
import type { TopUpMethod } from './api'
import { walletKeys } from './queries'

const strings = en.pages.wallet

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

interface TopUpFormProps {
  role: UserRole | undefined
  onCancel: () => void
  onSuccess: () => void
}

interface FormErrors {
  amount?: string
  customerId?: string
}

interface TopUpValues {
  amount: string
  method: TopUpMethod
  customerId?: string
}

export function TopUpForm({ role, onCancel, onSuccess }: TopUpFormProps) {
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<TopUpMethod>('card')
  const [customerId, setCustomerId] = useState('')
  const [errors, setErrors] = useState<FormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const { key, regenerate } = useIdempotencyKey()

  const canUseAgentCash = role === 'agent'

  const mutation = useMutation({
    mutationFn: (values: TopUpValues) =>
      createTopUp(
        {
          amount: values.amount,
          method: values.method,
          ...(values.customerId ? { customerId: values.customerId } : {}),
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
    if (method === 'agent_cash' && !UUID_PATTERN.test(trimmedCustomerId)) {
      nextErrors.customerId = strings.customerIdError
    }

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      return
    }

    mutation.mutate({
      amount: normalize(trimmedAmount),
      method,
      ...(method === 'agent_cash'
        ? { customerId: trimmedCustomerId }
        : {}),
    })
  }

  const chooseMethod = (next: TopUpMethod) => {
    setMethod(next)
    setErrors((current) => ({ ...current, customerId: undefined }))
  }

  return (
    <section className="wallet-topup" aria-labelledby="wallet-topup-heading">
      <form className="wallet-form" onSubmit={handleSubmit} noValidate>
        <div className="wallet-form__intro">
          <h2 className="wallet-form__heading" id="wallet-topup-heading">
            {strings.topUpTitle}
          </h2>
          <p className="wallet-form__description">
            {strings.topUpDescription}
          </p>
        </div>

        {formError ? (
          <p className="form-error" role="alert">
            {formError}
          </p>
        ) : null}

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

        <fieldset className="wallet-form__methods">
          <legend className="field__label">{strings.method}</legend>
          <div className="wallet-form__options">
            <label className="wallet-form__option">
              <input
                type="radio"
                name="top-up-method"
                value="card"
                checked={method === 'card'}
                onChange={() => chooseMethod('card')}
                disabled={pending}
              />
              <span>
                <span className="wallet-form__option-label">
                  {strings.card}
                </span>
                <span className="wallet-form__option-hint">
                  {strings.cardHint}
                </span>
              </span>
            </label>

            {canUseAgentCash ? (
              <label className="wallet-form__option">
                <input
                  type="radio"
                  name="top-up-method"
                  value="agent_cash"
                  checked={method === 'agent_cash'}
                  onChange={() => chooseMethod('agent_cash')}
                  disabled={pending}
                />
                <span>
                  <span className="wallet-form__option-label">
                    {strings.agentCash}
                  </span>
                  <span className="wallet-form__option-hint">
                    {strings.agentCashHint}
                  </span>
                </span>
              </label>
            ) : null}
          </div>
        </fieldset>

        {method === 'agent_cash' && canUseAgentCash ? (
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
        ) : null}

        <div className="wallet-form__actions">
          <Button type="submit" loading={pending}>
            {pending ? strings.submitting : strings.submit}
          </Button>
          <Button variant="ghost" onClick={onCancel} disabled={pending}>
            {strings.cancel}
          </Button>
        </div>
      </form>
    </section>
  )
}
