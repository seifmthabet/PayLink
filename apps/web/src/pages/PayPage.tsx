import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { PageTitle } from '../components/PageTitle'
import { Spinner } from '../components/Spinner'
import { userMessage } from '../api/errors'
import type {
  InquiryRequest,
  InquiryResponse,
  InputField,
} from '../api/types'
import { en } from '../i18n/en'
import { useIntentKey } from '../lib/idempotency'
import { isValidAmount, normalize } from '../lib/money'
import { walletKeys } from '../features/wallet/queries'
import { BillerStep } from '../features/pay/BillerStep'
import { DetailsStep } from '../features/pay/DetailsStep'
import { PaymentOutcome } from '../features/pay/PaymentOutcome'
import { PaySteps } from '../features/pay/PaySteps'
import type { PayStep } from '../features/pay/PaySteps'
import { ReviewStep } from '../features/pay/ReviewStep'
import { createInquiry, createPayment } from '../features/pay/api'
import { outcomeForError, outcomeForPayment } from '../features/pay/outcome'
import type { PaymentOutcomeState } from '../features/pay/outcome'
import { useBillerQuery, useBillersQuery } from '../features/pay/queries'
import {
  buildCustomerInputs,
  buildIntentFingerprint,
  isExpired,
  isTopUpBiller,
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
  const payingRef = useRef(false)

  const billersQuery = useBillersQuery()
  const billerQuery = useBillerQuery(billerCode)
  const topUp = isTopUpBiller(billerCode)
  const service = billerQuery.data?.services?.find(
    (entry) => entry.code === serviceCode,
  )

  const intentAmount = confirmed?.amount ?? ''
  const fingerprint =
    inquiry?.inquiryId && confirmed && service
      ? buildIntentFingerprint({
          serviceId: service.id ?? service.code ?? '',
          inputs: confirmed.inputs,
          amount: intentAmount,
          inquiryId: inquiry.inquiryId,
        })
      : null
  const idempotencyKey = useIntentKey(fingerprint)

  const inquiryMutation = useMutation({ mutationFn: createInquiry })

  const paymentMutation = useMutation({
    mutationFn: (input: { inquiryId: string; key: string }) =>
      createPayment(input.inquiryId, input.key),
    onSuccess: (payment) => {
      setOutcome(outcomeForPayment(payment))
      setStep('outcome')
      void queryClient.invalidateQueries({ queryKey: walletKeys.all })
      void queryClient.invalidateQueries({ queryKey: ['payments'] })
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
      customerInputs: buildCustomerInputs(values, amount, topUp),
    }
  }

  const acceptInquiry = (
    result: InquiryResponse,
    inputs: Record<string, string>,
  ) => {
    setInquiry(result)
    setConfirmed({
      inputs,
      amount: topUp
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
    if (topUp) {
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
        setFormError(userMessage(error))
      },
    })
  }

  const payNow = () => {
    if (
      payingRef.current ||
      paymentMutation.isPending ||
      !inquiry?.inquiryId ||
      !idempotencyKey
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

  return (
    <>
      <PageTitle title={strings.title} description={strings.description} />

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
            topUp={topUp}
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
          topUp={topUp}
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
          onRetry={retryPayment}
          onStartOver={startOver}
        />
      ) : null}
    </>
  )
}
