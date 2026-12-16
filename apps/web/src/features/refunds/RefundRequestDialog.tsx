import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/Button'
import { Dialog } from '../../components/Dialog'
import {
  AmountDisplay,
  ReferenceId,
  StatusBanner,
} from '../../components/Financial'
import {
  fieldErrorsMap,
  requestIdOf,
  userMessage,
} from '../../api/errors'
import { en } from '../../i18n/en'
import { paymentKeys } from '../payments/queries'
import { createRefundRequest } from './api'
import type { RefundRequest } from './api'
import { refundKeys } from './queries'
import './refunds.css'

const MIN_REASON_LENGTH = 3
const MAX_REASON_LENGTH = 500
const strings = en.pages.paymentDetail.refund

interface RefundRequestDialogProps {
  open: boolean
  reference: string
  amount: string
  currency?: string
  onClose: () => void
  onSubmitted: (refund: RefundRequest) => void
}

type DialogStep = 'form' | 'confirm'

export function RefundRequestDialog({
  open,
  reference,
  amount,
  currency,
  onClose,
  onSubmitted,
}: RefundRequestDialogProps) {
  const queryClient = useQueryClient()
  const fieldId = useId()
  const hintId = `${fieldId}-hint`
  const errorId = `${fieldId}-error`

  const [step, setStep] = useState<DialogStep>('form')
  const [reason, setReason] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [apiError, setApiError] = useState<unknown>(null)

  const trimmedReason = reason.trim()

  const mutation = useMutation({
    mutationFn: (submittedReason: string) =>
      createRefundRequest(reference, submittedReason),
    onSuccess: async (refund) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: refundKeys.all }),
        queryClient.invalidateQueries({
          queryKey: paymentKeys.detail(reference),
        }),
      ])
      setStep('form')
      setReason('')
      setFieldError(null)
      setApiError(null)
      onSubmitted(refund)
    },
    onError: (error) => {
      const fields = fieldErrorsMap(error)
      if (fields.reason) {
        setFieldError(fields.reason)
        setStep('form')
      }
      setApiError(error)
    },
  })

  const handleClose = () => {
    if (mutation.isPending) return
    setStep('form')
    setFieldError(null)
    setApiError(null)
    onClose()
  }

  const handleContinue = () => {
    setApiError(null)
    if (
      trimmedReason.length < MIN_REASON_LENGTH ||
      trimmedReason.length > MAX_REASON_LENGTH
    ) {
      setFieldError(strings.reasonLengthError)
      return
    }
    setFieldError(null)
    setStep('confirm')
  }

  const handleConfirm = () => {
    if (mutation.isPending) return
    setApiError(null)
    mutation.mutate(trimmedReason)
  }

  const errorRequestId = apiError ? requestIdOf(apiError) : ''
  const describedBy =
    [hintId, fieldError ? errorId : null].filter(Boolean).join(' ') || undefined

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title={step === 'confirm' ? strings.confirmTitle : strings.dialogTitle}
      description={
        step === 'confirm'
          ? strings.confirmDescription
          : strings.dialogDescription
      }
      footer={
        step === 'form' ? (
          <>
            <Button
              variant="secondary"
              onClick={handleClose}
              disabled={mutation.isPending}
            >
              {en.common.cancel}
            </Button>
            <Button onClick={handleContinue}>{strings.continueButton}</Button>
          </>
        ) : (
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setApiError(null)
                setStep('form')
              }}
              disabled={mutation.isPending}
            >
              {strings.backButton}
            </Button>
            <Button loading={mutation.isPending} onClick={handleConfirm}>
              {mutation.isPending ? strings.submitting : strings.confirmButton}
            </Button>
          </>
        )
      }
    >
      <dl className="refund-dialog__summary">
        <div>
          <dt>{strings.paymentLabel}</dt>
          <dd>
            <ReferenceId value={reference} />
          </dd>
        </div>
        <div>
          <dt>{strings.amountLabel}</dt>
          <dd>
            <AmountDisplay value={amount} currency={currency} />
          </dd>
        </div>
      </dl>

      {step === 'form' ? (
        <div className="field">
          <label className="field__label" htmlFor={fieldId}>
            {strings.reasonLabel}
          </label>
          <textarea
            id={fieldId}
            className={[
              'field__input',
              'refund-dialog__textarea',
              fieldError ? 'field__input--invalid' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            rows={4}
            value={reason}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={describedBy}
            onChange={(event) => {
              setReason(event.target.value)
              setFieldError(null)
              setApiError(null)
            }}
          />
          <div className="refund-dialog__meta">
            <p className="field__hint" id={hintId}>
              {strings.reasonHint}
            </p>
            <span className="refund-dialog__counter">
              {strings.characterCount(trimmedReason.length)}
            </span>
          </div>
          {fieldError ? (
            <p className="field__error" id={errorId} role="alert">
              {fieldError}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="refund-dialog__reason-box">
          <p className="refund-dialog__reason-label">{strings.reasonLabel}</p>
          <p className="refund-dialog__reason-text">{trimmedReason}</p>
        </div>
      )}

      {apiError ? (
        <div className="refund-dialog__error">
          <StatusBanner
            tone="error"
            title={userMessage(apiError)}
            description={
              errorRequestId
                ? `${en.errors.requestIdLabel}: ${errorRequestId}`
                : undefined
            }
          />
        </div>
      ) : null}
    </Dialog>
  )
}
