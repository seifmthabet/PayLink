import { useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Field } from '../../components/Field'
import { ReferenceId, StatusBanner } from '../../components/Financial'
import { SearchIcon } from '../../components/Icons'
import { Tag } from '../../components/Tag'
import {
  AppError,
  fieldErrorsMap,
  requestIdOf,
  userMessage,
} from '../../api/errors'
import type { CustomerLookup } from '../../api/types'
import { en } from '../../i18n/en'
import { lookupCustomer } from './api'
import { useAgentCustomer } from './useAgentCustomer'
import './agent.css'

const strings = en.pages.agent

interface AgentCustomerLookupProps {
  title?: string
  description?: string
  embedded?: boolean
  onSelectCustomer?: (customer: CustomerLookup) => void
  onClearCustomer?: () => void
  renderSelectedActions?: (customer: CustomerLookup) => ReactNode
}

export function CustomerStatusTags({ customer }: { customer: CustomerLookup }) {
  const verification = customer.verificationLevel
  const status = customer.status

  return (
    <div className="agent-customer-card__tags">
      {verification ? (
        <Tag tone={verification === 'verified' ? 'green' : 'gray'}>
          {`${strings.verificationLabel}: ${strings.verificationLevel[verification]}`}
        </Tag>
      ) : null}
      {status ? (
        <Tag tone={status === 'active' ? 'green' : 'red'}>
          {`${strings.statusLabel}: ${strings.accountStatus[status]}`}
        </Tag>
      ) : null}
    </div>
  )
}

export function AgentCustomerLookup({
  title = strings.lookupTitle,
  description = strings.lookupHint,
  embedded = false,
  onSelectCustomer,
  onClearCustomer,
  renderSelectedActions,
}: AgentCustomerLookupProps) {
  const { selectedCustomer, selectCustomer, clearCustomer } = useAgentCustomer()
  const [identifier, setIdentifier] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [lookupError, setLookupError] = useState<{
    message: string
    requestId: string
  } | null>(null)
  const [foundCustomer, setFoundCustomer] = useState<CustomerLookup | null>(
    null,
  )

  const mutation = useMutation({
    mutationFn: lookupCustomer,
    onSuccess: (customer) => {
      setFieldError(null)
      setLookupError(null)
      setFoundCustomer(customer)
    },
    onError: (error) => {
      setFoundCustomer(null)
      const fields = fieldErrorsMap(error)
      if (fields.identifier) {
        setFieldError(fields.identifier)
      }
      const message =
        error instanceof AppError && error.status === 404
          ? strings.notFound
          : userMessage(error)
      setLookupError({
        message,
        requestId: requestIdOf(error),
      })
    },
  })

  const handleSearch = () => {
    const trimmed = identifier.trim()
    setLookupError(null)

    if (trimmed.length < 3) {
      setFieldError(strings.lookupTooShort)
      return
    }

    setFieldError(null)
    mutation.mutate(trimmed)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      handleSearch()
    }
  }

  const displayedCustomer = foundCustomer ?? selectedCustomer
  const isSelectedMatch =
    Boolean(selectedCustomer) &&
    displayedCustomer?.id === selectedCustomer?.id

  const handleSelect = (customer: CustomerLookup) => {
    selectCustomer(customer)
    onSelectCustomer?.(customer)
  }

  const handleClear = () => {
    clearCustomer()
    setFoundCustomer(null)
    setIdentifier('')
    setFieldError(null)
    setLookupError(null)
    onClearCustomer?.()
  }

  const content = (
    <div className="agent-lookup">
      {title ? (
        <div>
          <h2 className="wallet-form__heading">{title}</h2>
          {description ? (
            <p className="wallet-form__description">{description}</p>
          ) : null}
        </div>
      ) : null}

      <div className="agent-lookup__search">
        <div className="agent-lookup__field">
          <Field
            label={strings.identifierLabel}
            placeholder={strings.identifierPlaceholder}
            leadingIcon={<SearchIcon size={16} />}
            error={fieldError ?? undefined}
            value={identifier}
            onChange={(event) => {
              setIdentifier(event.target.value)
              setFieldError(null)
              setLookupError(null)
            }}
            onKeyDown={handleKeyDown}
            autoComplete="off"
            spellCheck={false}
            disabled={mutation.isPending}
          />
        </div>
        <Button
          type="button"
          variant="secondary"
          loading={mutation.isPending}
          onClick={handleSearch}
        >
          {mutation.isPending ? strings.searching : strings.search}
        </Button>
      </div>

      {lookupError ? (
        <StatusBanner
          tone="error"
          role="alert"
          title={lookupError.message}
          description={
            lookupError.requestId
              ? `${en.errors.requestIdLabel}: ${lookupError.requestId}`
              : undefined
          }
        />
      ) : null}

      {displayedCustomer ? (
        <Card className="agent-customer-card">
          <div className="agent-customer-card__header">
            <div>
              <h3 className="agent-customer-card__name">
                {displayedCustomer.name}
              </h3>
            </div>
            <div className="agent-customer-card__tags">
              {isSelectedMatch ? (
                <Tag tone="blue">{strings.selectedBadge}</Tag>
              ) : null}
              <CustomerStatusTags customer={displayedCustomer} />
            </div>
          </div>

          {displayedCustomer.status === 'blocked' ? (
            <StatusBanner
              tone="error"
              role="alert"
              title={strings.blockedWarningTitle}
              description={strings.blockedWarningDescription}
            />
          ) : null}

          <dl className="agent-customer-card__grid">
            <div>
              <dt>{strings.maskedPhoneLabel}</dt>
              <dd className="mono">{displayedCustomer.maskedPhone}</dd>
            </div>
            <div>
              <dt>{strings.customerIdLabel}</dt>
              <dd>
                <ReferenceId value={displayedCustomer.id} />
              </dd>
            </div>
          </dl>

          <div className="agent-customer-card__actions">
            {!isSelectedMatch ? (
              <Button
                type="button"
                onClick={() => handleSelect(displayedCustomer)}
              >
                {strings.selectCustomer}
              </Button>
            ) : (
              <>
                {renderSelectedActions?.(displayedCustomer)}
                <Button
                  type="button"
                  variant="ghost"
                  onClick={handleClear}
                >
                  {strings.clearSelection}
                </Button>
              </>
            )}
          </div>
        </Card>
      ) : null}
    </div>
  )

  return embedded ? content : <Card variant="elevated">{content}</Card>
}
