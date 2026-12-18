import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../components/Button'
import { StatusBanner } from '../components/Financial'
import { PageTitle } from '../components/PageTitle'
import { Spinner } from '../components/Spinner'
import { fieldErrorsMap, userMessage } from '../api/errors'
import type {
  InquiryRequest,
  InquiryResponse,
  InputField,
} from '../api/types'
import { en } from '../i18n/en'
import { useIntentKey } from '../lib/idempotency'
import { isValidAmount, normalize } from '../lib/money'
import { useAuth } from '../features/auth/useAuth'
import {
  AgentCustomerLookup,
  CustomerStatusTags,
} from '../features/agent/AgentCustomerLookup'
import { useAgentCustomer } from '../features/agent/useAgentCustomer'
import { walletKeys, useWalletQuery } from '../features/wallet/queries'
import { paymentKeys } from '../features/payments/queries'
import { BillerStep } from '../features/pay/BillerStep'
import { DetailsStep } from '../features/pay/DetailsStep'
import { PaymentOutcome } from '../features/pay/PaymentOutcome'
import { PaySteps } from '../features/pay/PaySteps'
import type { PayStep } from '../features/pay/PaySteps'
import { ReviewStep } from '../features/pay/ReviewStep'
import {
  createAgentPaymentWithMeta,
  createInquiry,
  createPaymentWithMeta,
} from '../features/pay/api'
import { outcomeForError, outcomeForPayment } from '../features/pay/outcome'
import type { PaymentOutcomeState } from '../features/pay/outcome'
import {
  useAccountLimitsQuery,
  useBillerQuery,
  useBillersQuery,
} from '../features/pay/queries'
import {
  buildCustomerInputs,
  buildIntentFingerprint,
  isExpired,
  isOpenAmountService,
  serviceAmountMode,
  validateAmount,
  validateInputField,
  validateServiceInputs,
} from '../features/pay/validation'
import './PayPage.css'

const strings = en.pages.pay

interface ConfirmedIntent {
  inputs: Record<string, string>
  amount: string
}

export function PayPage() {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const isAgent = user?.role === 'agent'
  const { selectedCustomer, clearCustomer } = useAgentCustomer()

  const [step, setStep] = useState<PayStep>('biller')
  const [billerCode, setBillerCode] = useState('')
  const [serviceCode, setServiceCode] = useState('')
  const [values, setValues] = useState<Record<string, string>>({})
  const [amount, setAmount] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [inquiry, setInquiry] = useState<InquiryResponse | null>(null)
  const [confirmed, setConfirmed] = useState<ConfirmedIntent | null>(null)
  const [refreshed, setRefreshed] = useState(false)
  const [reviewError, setReviewError] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<PaymentOutcomeState | null>(null)
  const [changingCustomer, setChangingCustomer] = useState(false)
  const payingRef = useRef(false)

  const billersQuery = useBillersQuery()
  const billerQuery = useBillerQuery(billerCode)
  const walletQuery = useWalletQuery()
  const limitsQuery = useAccountLimitsQuery()
  const service = billerQuery.data?.services?.find(
    (entry) => entry.code === serviceCode,
  )
  const amountMode = serviceAmountMode(service)
  const openAmount = isOpenAmountService(service)

  const intentAmount = confirmed?.amount ?? ''
  const fingerprint =
    inquiry?.inquiryId && confirmed && service
      ? buildIntentFingerprint({
          serviceId: service.id ?? service.code ?? '',
          inputs: confirmed.inputs,
          amount: intentAmount,
          inquiryId: inquiry.inquiryId,
          customerId: isAgent ? selectedCustomer?.id : undefined,
        })
      : null
  const idempotencyKey = useIntentKey(fingerprint)

  const inquiryMutation = useMutation({ mutationFn: createInquiry })

  const paymentMutation = useMutation({
    mutationFn: (input: {
      inquiryId: string
      key: string
      customerId?: string
      billerCode: string
      serviceCode: string
      customerInputs: Record<string, string>
      amount?: string
    }) => {
      const payload = {
        billerCode: input.billerCode,
        serviceCode: input.serviceCode,
        customerInputs: input.customerInputs,
        inquiryId: input.inquiryId,
        ...(input.amount === undefined ? {} : { amount: input.amount }),
      }
      return isAgent && input.customerId
        ? createAgentPaymentWithMeta(payload, input.customerId, input.key)
        : createPaymentWithMeta(payload, input.key)
    },
    onSuccess: (result) => {
      setOutcome(
        outcomeForPayment(result.data, { replayed: result.replayed }),
      )
      setStep('outcome')
      void queryClient.invalidateQueries({ queryKey: walletKeys.all })
      void queryClient.invalidateQueries({ queryKey: paymentKeys.all })
    },
    onError: (error) => {
      setOutcome(outcomeForError(error))
      setStep('outcome')
    },
    onSettled: () => {
      payingRef.current = false
    },
  })

  const resetInquiry = () => {
    setInquiry(null)
    setConfirmed(null)
    setRefreshed(false)
    setReviewError(null)
    setFormError(null)
  }

  const chooseBiller = (code: string) => {
    setBillerCode(code)
    setServiceCode('')
    setValues({})
    setAmount('')
    setFieldErrors({})
    setOutcome(null)
    resetInquiry()
  }

  const chooseService = (code: string) => {
    setServiceCode(code)
    setValues({})
    setAmount('')
    setFieldErrors({})
    setOutcome(null)
    resetInquiry()
  }

  const changeValue = (name: string, value: string) => {
    setValues((current) => ({ ...current, [name]: value }))
    setFieldErrors((current) => {
      const next = { ...current }
      delete next[name]
      return next
    })
    resetInquiry()
  }

  const changeAmount = (value: string) => {
    setAmount(value)
    setFieldErrors((current) => {
      const next = { ...current }
      delete next.amount
      return next
    })
    resetInquiry()
  }

  const blurField = (field: InputField) => {
    const error = validateInputField(field, values[field.name] ?? '')
    setFieldErrors((current) => {
      const next = { ...current }
      if (error) {
        next[field.name] = error
      } else {
        delete next[field.name]
      }
      return next
    })
  }

  const blurAmount = () => {
    if (!service) return
    const error = validateAmount(service, amount)
    setFieldErrors((current) => {
      const next = { ...current }
      if (error) {
        next.amount = error
      } else {
        delete next.amount
      }
      return next
    })
  }

  const buildInquiryRequest = (): InquiryRequest | null => {
    if (!billerCode || !serviceCode) return null
    return {
      billerCode,
      serviceCode,
      customerInputs: buildCustomerInputs(service, values),
      ...(openAmount && isValidAmount(amount)
        ? { amount: normalize(amount.trim()) }
        : {}),
    }
  }

  const acceptInquiry = (
    result: InquiryResponse,
    inputs: Record<string, string>,
  ) => {
    setInquiry(result)
    setConfirmed({
      inputs,
      amount: openAmount
        ? isValidAmount(amount)
          ? normalize(amount)
          : (result.billAmount ?? '')
        : (result.billAmount ?? ''),
    })
    setStep('review')
    setRefreshed(false)
    setReviewError(null)
    setFormError(null)
  }

  const inquiryFailure = (result: InquiryResponse): string | null => {
    if (result.status === 'success' && result.inquiryId) {
      return null
    }
    return result.status === 'pending'
      ? strings.inquiryPending
      : strings.inquiryUnavailable
  }

  const submitDetails = () => {
    if (!service) return

    const errors = validateServiceInputs(service, values)
    if (openAmount) {
      const amountError = validateAmount(service, amount)
      if (amountError) {
        errors.amount = amountError
      }
    }

    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      return
    }

    const request = buildInquiryRequest()
    if (!request) return

    setFormError(null)
    setRefreshed(false)
    inquiryMutation.mutate(request, {
      onSuccess: (result) => {
        const failure = inquiryFailure(result)
        if (failure) {
          setFormError(failure)
          return
        }
        if (result.inquiryId) {
          acceptInquiry(result, request.customerInputs)
        }
      },
      onError: (error) => {
        const rawErrors = fieldErrorsMap(error)
        const nextFieldErrors: Record<string, string> = {}
        for (const [key, value] of Object.entries(rawErrors)) {
          const normalizedKey = key.startsWith('customerInputs.')
            ? key.slice('customerInputs.'.length)
            : key
          nextFieldErrors[normalizedKey] = value
        }
        if (Object.keys(nextFieldErrors).length > 0) {
          setFieldErrors(nextFieldErrors)
        }
        setFormError(userMessage(error))
      },
    })
  }

  const payNow = () => {
    if (
      payingRef.current ||
      paymentMutation.isPending ||
      !inquiry?.inquiryId ||
      !idempotencyKey ||
      (isAgent && !selectedCustomer?.id)
    ) {
      return
    }

    payingRef.current = true
    setReviewError(null)

    if (isExpired(inquiry.expiresAt)) {
      const request = buildInquiryRequest()
      if (!request) {
        payingRef.current = false
        return
      }

      setRefreshed(false)
      inquiryMutation.mutate(request, {
        onSuccess: (result) => {
          const failure = inquiryFailure(result)
          if (failure) {
            setReviewError(failure)
            return
          }
          if (result.inquiryId) {
            acceptInquiry(result, request.customerInputs)
            setRefreshed(true)
          }
        },
        onError: (error) => {
          setReviewError(userMessage(error))
        },
        onSettled: () => {
          payingRef.current = false
        },
      })
      return
    }

    paymentMutation.mutate({
      inquiryId: inquiry.inquiryId,
      key: idempotencyKey,
      billerCode,
      serviceCode,
      customerInputs: confirmed?.inputs ?? buildCustomerInputs(service, values),
      ...(openAmount && confirmed?.amount
        ? { amount: confirmed.amount }
        : {}),
      ...(isAgent && selectedCustomer?.id
        ? { customerId: selectedCustomer.id }
        : {}),
    })
  }

  const retryPayment = () => {
    if (!inquiry?.inquiryId || !idempotencyKey) return
    setOutcome(null)
    setStep('review')
    payNow()
  }

  const startOver = () => {
    setStep('biller')
    setBillerCode('')
    setServiceCode('')
    setValues({})
    setAmount('')
    setFieldErrors({})
    setOutcome(null)
    resetInquiry()
  }

  const goBackToBiller = () => {
    setStep('biller')
    resetInquiry()
  }

  const goBackToDetails = () => {
    setStep('details')
    setInquiry(null)
    setConfirmed(null)
    setRefreshed(false)
    setReviewError(null)
    setFormError(null)
  }

  const pendingPayment = paymentMutation.isPending
  const pendingInquiry = inquiryMutation.isPending
  const needsCustomerSelection = isAgent && (!selectedCustomer || changingCustomer)

  return (
    <>
      <PageTitle
        title={isAgent ? strings.agentTitle : strings.title}
        description={isAgent ? strings.agentDescription : strings.description}
      />

      {isAgent && selectedCustomer && !changingCustomer && step !== 'outcome' ? (
        <div className="agent-selected-banner">
          <div className="agent-selected-banner__info">
            <span className="agent-selected-banner__label">
              {strings.selectedCustomerLabel}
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
              onClick={() => setChangingCustomer(true)}
              disabled={pendingPayment || pendingInquiry}
            >
              {strings.changeCustomer}
            </Button>
          </div>
        </div>
      ) : null}

      {needsCustomerSelection && step !== 'outcome' ? (
        <div className="pay-notice">
          {!selectedCustomer ? (
            <div className="wallet-notice">
              <StatusBanner
                tone="info"
                title={en.pages.agent.noCustomerSelectedTitle}
                description={en.pages.agent.noCustomerSelectedDescription}
              />
            </div>
          ) : null}
          <AgentCustomerLookup
            onSelectCustomer={() => {
              setChangingCustomer(false)
              setStep('biller')
              resetInquiry()
            }}
            onClearCustomer={() => {
              clearCustomer()
              setStep('biller')
              resetInquiry()
            }}
          />
          {selectedCustomer ? (
            <div className="pay-actions">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setChangingCustomer(false)}
              >
                {en.common.cancel}
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <PaySteps step={step} />

          {step === 'biller' ? (
            <BillerStep
              billers={billersQuery.data}
              billersLoading={billersQuery.isPending}
              billersError={billersQuery.error}
              onRetryBillers={() => {
                void billersQuery.refetch()
              }}
              billerCode={billerCode}
              onBiller={chooseBiller}
              services={billerQuery.data?.services}
              servicesLoading={billerQuery.isPending}
              servicesError={billerQuery.error}
              onRetryServices={() => {
                void billerQuery.refetch()
              }}
              serviceCode={serviceCode}
              onService={chooseService}
              onContinue={() => setStep('details')}
            />
          ) : null}

          {step === 'details' ? (
            service ? (
              <DetailsStep
                service={service}
                amountMode={amountMode}
                values={values}
                amount={amount}
                errors={fieldErrors}
                formError={formError}
                submitting={pendingInquiry}
                onValueChange={changeValue}
                onAmountChange={changeAmount}
                onFieldBlur={blurField}
                onAmountBlur={blurAmount}
                onBack={goBackToBiller}
                onContinue={submitDetails}
              />
            ) : (
              <div className="pay-loading">
                <Spinner />
                <p>{en.common.loading}…</p>
              </div>
            )
          ) : null}

          {step === 'review' && inquiry ? (
            <ReviewStep
              inquiry={inquiry}
              amountMode={amountMode}
              customer={isAgent ? selectedCustomer : null}
              availableBalance={
                isAgent ? undefined : walletQuery.data?.availableBalance
              }
              walletCurrency={isAgent ? undefined : walletQuery.data?.currency}
              limits={isAgent ? undefined : limitsQuery.data}
              refreshed={refreshed}
              error={reviewError}
              pending={pendingPayment || pendingInquiry}
              onBack={goBackToDetails}
              onPay={payNow}
            />
          ) : null}

          {step === 'outcome' && outcome ? (
            <PaymentOutcome
              outcome={outcome}
              customer={isAgent ? selectedCustomer : null}
              showCommission={isAgent}
              onRetry={retryPayment}
              onCheckAgain={goBackToDetails}
              onStartOver={startOver}
            />
          ) : null}
        </>
      )}
    </>
  )
}
