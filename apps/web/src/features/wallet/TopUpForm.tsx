import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Field } from '../../components/Field'
import { ReferenceId, StatusBanner } from '../../components/Financial'
import { XCircleIcon } from '../../components/Icons'
import { AppError, fieldErrorsMap, requestIdOf, userMessage } from '../../api/errors'
import type { TopUp } from '../../api/types'
import { en } from '../../i18n/en'
import { useIdempotencyKey } from '../../lib/idempotency'
import { isValidAmount, normalize } from '../../lib/money'
import { AgentCustomerLookup, CustomerStatusTags } from '../agent/AgentCustomerLookup'
import { useAgentCustomer } from '../agent/useAgentCustomer'
import { useAuth } from '../auth/useAuth'
import { createTopUpWithMeta } from './api'
import type { TopUpMethod, TopUpRequest } from './api'
import { walletKeys } from './queries'

const strings = en.pages.wallet

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export interface TopUpOutcome {
  topUp: TopUp
  replayed: boolean
}

interface TopUpFormProps {
  onCancel: () => void
  onSuccess: (outcome?: TopUpOutcome) => void
}

interface FormErrors {
  amount?: string
  customerId?: string
}

export function TopUpForm({ onCancel, onSuccess }: TopUpFormProps) {
  const { user } = useAuth()
  const isAgent = user?.role === 'agent'
  const { selectedCustomer, clearCustomer } = useAgentCustomer()
  const queryClient = useQueryClient()
  const [method, setMethod] = useState<TopUpMethod>(
    isAgent ? 'agent_cash' : 'card',
  )
  const [amount, setAmount] = useState('')
  const [cardToken, setCardToken] = useState('')
  const [customerId, setCustomerId] = useState(() =>
    isAgent && selectedCustomer?.id ? selectedCustomer.id : '',
  )
  const [lookupOpen, setLookupOpen] = useState(false)
  const [errors, setErrors] = useState<FormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [errorRequestId, setErrorRequestId] = useState<string>('')
  const [cardUnavailable, setCardUnavailable] = useState(false)
  const { key, regenerate } = useIdempotencyKey()

  useEffect(() => {
    if (!isAgent || !selectedCustomer?.id) return
    setCustomerId(selectedCustomer.id)
    setErrors((current) => ({ ...current, customerId: undefined }))
  }, [isAgent, selectedCustomer?.id])

  const mutation = useMutation({
    mutationFn: (payload: TopUpRequest) => createTopUpWithMeta(payload, key),
    onSuccess: async (result) => {
      regenerate()
      setAmount('')
      setCardToken('')
      setCustomerId('')
      setCardUnavailable(false)
      setErrorRequestId('')
      await queryClient.invalidateQueries({ queryKey: walletKeys.all })
      onSuccess({ topUp: result.data, replayed: result.replayed })
    },
    onError: (error) => {
      if (
        error instanceof AppError &&
        (error.code === 'IDEMPOTENCY_KEY_REUSED' ||
          error.code === 'TOPUP_IDEMPOTENCY_KEY_REUSED')
      ) {
        regenerate()
      }
      const isProviderUnavailable =
        error instanceof AppError &&
        (error.code === 'TOPUP_PROVIDER_NOT_CONFIGURED' || error.status === 501)
      setCardUnavailable(isProviderUnavailable)
      setErrorRequestId(requestIdOf(error))
      const fieldErrors = fieldErrorsMap(error)
      if (fieldErrors.amount || fieldErrors.customerId) {
        setErrors((current) => ({
          ...current,
          ...(fieldErrors.amount ? { amount: fieldErrors.amount } : {}),
          ...(fieldErrors.customerId
            ? { customerId: fieldErrors.customerId }
            : {}),
        }))
      }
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
            <>
              <div className="wallet-method-pill">
                <span className="wallet-method-pill__title">
                  {strings.agentCash}
                </span>
                <span className="wallet-method-pill__hint">
                  {strings.agentCashHint}
                </span>
              </div>

              {selectedCustomer ? (
                <div className="agent-selected-banner">
                  <div className="agent-selected-banner__info">
                    <span className="agent-selected-banner__label">
                      {en.pages.agent.selectedSummaryTitle}
                    </span>
                    <div className="agent-selected-banner__meta">
                      <strong>{selectedCustomer.name}</strong>
                      <span aria-hidden="true">·</span>
                      <span className="mono">{selectedCustomer.maskedPhone}</span>
                    </div>
                    <CustomerStatusTags customer={selectedCustomer} />
                  </div>
                  <div className="agent-customer-card__actions">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setLookupOpen((open) => !open)}
                      disabled={pending}
                    >
                      {en.pages.pay.changeCustomer}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        clearCustomer()
                        setCustomerId('')
                        setLookupOpen(false)
                      }}
                      disabled={pending}
                    >
                      {en.pages.agent.clearSelection}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="agent-customer-card__actions">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setLookupOpen((open) => !open)}
                    disabled={pending}
                  >
                    {en.pages.agent.lookupTitle}
                  </Button>
                </div>
              )}

              {lookupOpen ? (
                <AgentCustomerLookup
                  embedded
                  onSelectCustomer={(customer) => {
                    setCustomerId(customer.id)
                    setErrors((current) => ({ ...current, customerId: undefined }))
                    setLookupOpen(false)
                  }}
                />
              ) : null}
            </>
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
                    setErrorRequestId('')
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
                    setErrorRequestId('')
                    setCardUnavailable(false)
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

          {cardUnavailable && method === 'card' ? (
            <StatusBanner
              tone="info"
              role="alert"
              title={en.errors.topUpProviderTitle}
              description={
                errorRequestId
                  ? `${en.errors.topUpProvider} (${en.errors.requestIdLabel}: ${errorRequestId})`
                  : en.errors.topUpProvider
              }
            >
              <div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setMethod('agent_cash')
                    setErrors({})
                    setFormError(null)
                    setErrorRequestId('')
                    setCardUnavailable(false)
                  }}
                >
                  {strings.switchToAgentCash}
                </Button>
              </div>
            </StatusBanner>
          ) : formError ? (
            <p className="form-error" role="alert">
              <span className="form-error__icon" aria-hidden="true">
                <XCircleIcon size={16} />
              </span>
              <span>
                {errorRequestId
                  ? `${formError} (${en.errors.requestIdLabel}: ${errorRequestId})`
                  : formError}
              </span>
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
