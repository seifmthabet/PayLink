import type { FormEvent } from 'react'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Field } from '../../components/Field'
import { XCircleIcon } from '../../components/Icons'
import type { BillerService, InputField } from '../../api/types'
import { en } from '../../i18n/en'

const strings = en.pages.pay

interface DetailsStepProps {
  service: BillerService
  topUp: boolean
  values: Record<string, string>
  amount: string
  errors: Record<string, string>
  formError: string | null
  submitting: boolean
  onValueChange: (name: string, value: string) => void
  onAmountChange: (value: string) => void
  onFieldBlur: (field: InputField) => void
  onAmountBlur: () => void
  onBack: () => void
  onContinue: () => void
}

export function DetailsStep({
  service,
  topUp,
  values,
  amount,
  errors,
  formError,
  submitting,
  onValueChange,
  onAmountChange,
  onFieldBlur,
  onAmountBlur,
  onBack,
  onContinue,
}: DetailsStepProps) {
  const fields = service.inputFields ?? []

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onContinue()
  }

  return (
    <Card variant="elevated" className="pay-step">
      <section aria-labelledby="pay-details-heading">
        <h2 className="pay-step__heading" id="pay-details-heading">
          {strings.detailsTitle}
        </h2>
        <p className="pay-step__lead">
          {service.name}
          {topUp ? ` — ${strings.topUpNote}` : ''}
        </p>

        <form className="pay-form" onSubmit={handleSubmit} noValidate>
          {formError ? (
            <p className="form-error" role="alert">
              <span className="form-error__icon" aria-hidden="true">
                <XCircleIcon size={16} />
              </span>
              <span>{formError}</span>
            </p>
          ) : null}

          {fields.map((field) => (
            <Field
              key={field.name}
              label={`${field.label ?? field.name}${field.required ? ' *' : ''}`}
              error={errors[field.name]}
              value={values[field.name] ?? ''}
              onChange={(event) => onValueChange(field.name, event.target.value)}
              onBlur={() => onFieldBlur(field)}
              inputMode={field.type === 'number' ? 'numeric' : undefined}
              autoComplete="off"
              required={field.required}
              disabled={submitting}
            />
          ))}

          {topUp ? (
            <Field
              label={`${strings.topUpAmount} *`}
              hint={strings.amountHint}
              error={errors.amount}
              value={amount}
              onChange={(event) => onAmountChange(event.target.value)}
              onBlur={onAmountBlur}
              inputMode="decimal"
              autoComplete="off"
              required
              disabled={submitting}
            />
          ) : (
            <p className="pay-note">{strings.billAmountHint}</p>
          )}

          {fields.length === 0 && !topUp ? (
            <p className="pay-note">{strings.noInputs}</p>
          ) : null}

          <div className="pay-actions">
            <Button variant="secondary" onClick={onBack} disabled={submitting}>
              {strings.back}
            </Button>
            <Button type="submit" loading={submitting}>
              {submitting ? strings.checking : strings.continue}
            </Button>
          </div>
        </form>
      </section>
    </Card>
  )
}
