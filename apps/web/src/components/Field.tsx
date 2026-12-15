import { useId } from 'react'
import type { InputHTMLAttributes, ReactNode } from 'react'
import './Field.css'

export interface FieldProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id?: string
  label: string
  hint?: string
  error?: string
  leadingIcon?: ReactNode
  trailingIcon?: ReactNode
}

export function Field({
  id,
  label,
  hint,
  error,
  leadingIcon,
  trailingIcon,
  className,
  ...inputProps
}: FieldProps) {
  const generatedId = useId()
  const fieldId = id ?? generatedId
  const hintId = `${fieldId}-hint`
  const errorId = `${fieldId}-error`

  const describedBy =
    [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') ||
    undefined

  const inputClasses = [
    'field__input',
    leadingIcon ? 'field__input--with-leading' : '',
    trailingIcon ? 'field__input--with-trailing' : '',
    error ? 'field__input--invalid' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className="field">
      <label className="field__label" htmlFor={fieldId}>
        {label}
      </label>
      <div className="field__control">
        {leadingIcon ? (
          <span className="field__icon field__icon--leading" aria-hidden="true">
            {leadingIcon}
          </span>
        ) : null}
        <input
          {...inputProps}
          id={fieldId}
          className={inputClasses}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        />
        {trailingIcon ? (
          <span className="field__icon field__icon--trailing" aria-hidden="true">
            {trailingIcon}
          </span>
        ) : null}
      </div>
      {hint ? (
        <p className="field__hint" id={hintId}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className="field__error" id={errorId}>
          {error}
        </p>
      ) : null}
    </div>
  )
}
