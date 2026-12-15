import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Field } from '../../components/Field'
import { ReferenceId } from '../../components/Financial'
import { XCircleIcon } from '../../components/Icons'
import { userMessage } from '../../api/errors'
import { en } from '../../i18n/en'
import { useIdempotencyKey } from '../../lib/idempotency'
import { isValidAmount, normalize } from '../../lib/money'
import { useAuth } from '../auth/useAuth'
import { createTopUp } from './api'
import type { TopUpMethod, TopUpRequest } from './api'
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

export function TopUpForm({ onCancel, onSuccess }: TopUpFormProps) {
  const { user } = useAuth()
  const isAgent = user?.role === 'agent'
  const queryClient = useQueryClient()
  const [method, setMethod] = useState<TopUpMethod>(
    isAgent ? 'agent_cash' : 'card',
  )
  const [amount, setAmount] = useState('')
  const [cardToken, setCardToken] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [errors, setErrors] = useState<FormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const { key, regenerate } = useIdempotencyKey()

  const mutation = useMutation({
    mutationFn: (payload: TopUpRequest) => createTopUp(payload, key),
    onSuccess: async () => {
      regenerate()
      setAmount('')
      setCardToken('')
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
    const trimmedCardToken = cardToken.trim()

    if (!isValidAmount(trimmedAmount)) {
      nextErrors.amount = strings.amountError
    }

    if (isAgent && !UUID_PATTERN.test(trimmedCustomerId)) {
      nextErrors.customerId = strings.customerIdError
    }

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      return
    }

    if (isAgent) {
      mutation.mutate({
        amount: normalize(trimmedAmount),
        method: 'agent_cash',
        customerId: trimmedCustomerId,
      })
      return
    }

    mutation.mutate({
      amount: normalize(trimmedAmount),
      method: 'card',
      ...(trimmedCardToken ? { cardToken: trimmedCardToken } : {}),
    })
  }

  const showCustomerCashInfo = !isAgent && method === 'agent_cash'

  return (
    <section aria-labelledby="wallet-topup-heading">
      <Card variant="action" className="wallet-topup-card">
        <form className="wallet-form" onSubmit={handleSubmit} noValidate>
          <div className="wallet-form__intro">
            <h2 className="wallet-form__heading" id="wallet-topup-heading">
              {isAgent ? strings.topUpTitle : strings.customerTopUpTitle}
            </h2>
            <p className="wallet-form__description">
              {isAgent
                ? strings.topUpDescription
                : strings.customerTopUpDescription}
            </p>
          </div>

          {isAgent ? (
            <div className="wallet-method-pill">
              <span className="wallet-method-pill__title">
                {strings.agentCash}
              </span>
              <span className="wallet-method-pill__hint">
                {strings.agentCashHint}
              </span>
            </div>
          ) : (
            <fieldset className="wallet-methods" disabled={pending}>
              <legend className="wallet-methods__legend">
                {strings.method}
              </legend>

              <label
                className={`wallet-method-option ${method === 'card' ? 'wallet-method-option--selected' : ''}`}
              >
                <input
                  className="wallet-method-option__input"
                  type="radio"
                  name="topUpMethod"
                  value="card"
                  checked={method === 'card'}
                  onChange={() => {
                    setMethod('card')
                    setErrors({})
                    setFormError(null)
                  }}
                />
                <span className="wallet-method-option__body">
                  <span className="wallet-method-option__title">
                    {strings.cardMethod}
                  </span>
                  <span className="wallet-method-option__hint">
                    {strings.cardMethodHint}
                  </span>
                </span>
              </label>

              <label
                className={`wallet-method-option ${method === 'agent_cash' ? 'wallet-method-option--selected' : ''}`}
              >
                <input
                  className="wallet-method-option__input"
                  type="radio"
                  name="topUpMethod"
                  value="agent_cash"
                  checked={method === 'agent_cash'}
                  onChange={() => {
                    setMethod('agent_cash')
                    setErrors({})
                    setFormError(null)
                  }}
                />
                <span className="wallet-method-option__body">
                  <span className="wallet-method-option__title">
                    {strings.agentCash}
                  </span>
                  <span className="wallet-method-option__hint">
                    {strings.agentCashCustomerHint}
                  </span>
                </span>
              </label>
            </fieldset>
          )}

          {formError ? (
            <p className="form-error" role="alert">
              <span className="form-error__icon" aria-hidden="true">
                <XCircleIcon size={16} />
              </span>
              <span>{formError}</span>
            </p>
          ) : null}

          {showCustomerCashInfo ? (
            user?.id ? (
              <div className="wallet-account-box">
                <span className="wallet-account-box__label">
                  {strings.yourAccountId}
                </span>
                <ReferenceId
                  value={user.id}
                  copyable
                  copyLabel={strings.copyAccountId}
                  copiedLabel={strings.copiedAccountId}
                />
              </div>
            ) : null
          ) : (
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

              {isAgent ? (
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
              ) : (
                <Field
                  label={strings.cardToken}
                  hint={strings.cardTokenHint}
                  value={cardToken}
                  onChange={(event) => setCardToken(event.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={pending}
                />
              )}
            </div>
          )}

          <div className="wallet-form__actions">
            {showCustomerCashInfo ? null : (
              <Button type="submit" loading={pending}>
                {isAgent
                  ? pending
                    ? strings.submitting
                    : strings.submit
                  : pending
                    ? strings.cardSubmitting
                    : strings.cardSubmit}
              </Button>
            )}
            <Button variant="secondary" onClick={onCancel} disabled={pending}>
              {isAgent ? strings.cancel : strings.close}
            </Button>
          </div>
        </form>
      </Card>
    </section>
  )
}
