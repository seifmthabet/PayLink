import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Field } from '../../components/Field'
import { XCircleIcon } from '../../components/Icons'
import { PageTitle } from '../../components/PageTitle'
import { fieldErrorsMap, userMessage } from '../../api/errors'
import { en } from '../../i18n/en'
import { homeForRole } from './roles'
import { useAuth } from './useAuth'
import './auth.css'

const strings = en.pages.register
const validation = strings.validation

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_PATTERN = /^\+?\d{8,15}$/

interface RegisterValues {
  name: string
  identifier: string
  phone: string
  email: string
  password: string
}

type FieldName = keyof RegisterValues
type FieldErrors = Partial<Record<FieldName, string>>

const emptyValues: RegisterValues = {
  name: '',
  identifier: '',
  phone: '',
  email: '',
  password: '',
}

function validate(values: RegisterValues): FieldErrors {
  const errors: FieldErrors = {}

  if (values.name.trim().length < 2) {
    errors.name = validation.name
  }
  if (!values.identifier.trim() || values.identifier.trim().length > 64) {
    errors.identifier = validation.identifier
  }
  if (!PHONE_PATTERN.test(values.phone.trim())) {
    errors.phone = validation.phone
  }
  if (!EMAIL_PATTERN.test(values.email.trim())) {
    errors.email = validation.email
  }
  if (values.password.length < 8) {
    errors.password = validation.password
  }

  return errors
}

export function RegisterPage() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [values, setValues] = useState<RegisterValues>(emptyValues)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const update = (field: FieldName, value: string) => {
    setValues((current) => ({ ...current, [field]: value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)

    const nextErrors = validate(values)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      return
    }

    setSubmitting(true)
    try {
      const user = await register({
        name: values.name.trim(),
        identifier: values.identifier.trim(),
        phone: values.phone.trim(),
        email: values.email.trim(),
        password: values.password,
      })
      navigate(homeForRole(user.role), { replace: true })
    } catch (error) {
      const serverFieldErrors = fieldErrorsMap(error)
      if (Object.keys(serverFieldErrors).length > 0) {
        setErrors((current) => ({ ...current, ...serverFieldErrors }))
      }
      setFormError(userMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="auth-shell">
      <main className="auth-container">
        <Link className="auth-brand" to="/">
          <span className="auth-brand__mark" aria-hidden="true">
            P
          </span>
          <span>{en.app.name}</span>
        </Link>

        <Card variant="elevated" className="auth-card">
          <PageTitle title={strings.title} description={strings.description} />

          <form className="form-stack" onSubmit={handleSubmit} noValidate>
            <Field
              label={strings.name}
              name="name"
              autoComplete="name"
              value={values.name}
              onChange={(event) => update('name', event.target.value)}
              error={errors.name}
              disabled={submitting}
            />
            <Field
              label={strings.identifier}
              name="identifier"
              autoComplete="off"
              hint={strings.identifierHint}
              value={values.identifier}
              onChange={(event) => update('identifier', event.target.value)}
              error={errors.identifier}
              disabled={submitting}
            />
            <Field
              label={strings.phone}
              name="phone"
              type="tel"
              autoComplete="tel"
              hint={strings.phoneHint}
              value={values.phone}
              onChange={(event) => update('phone', event.target.value)}
              error={errors.phone}
              disabled={submitting}
            />
            <Field
              label={strings.email}
              name="email"
              type="email"
              autoComplete="email"
              value={values.email}
              onChange={(event) => update('email', event.target.value)}
              error={errors.email}
              disabled={submitting}
            />
            <Field
              label={strings.password}
              name="password"
              type="password"
              autoComplete="new-password"
              hint={strings.passwordHint}
              value={values.password}
              onChange={(event) => update('password', event.target.value)}
              error={errors.password}
              disabled={submitting}
            />

            {formError ? (
              <p className="form-error" role="alert">
                <span className="form-error__icon" aria-hidden="true">
                  <XCircleIcon size={16} />
                </span>
                <span>{formError}</span>
              </p>
            ) : null}

            <Button
              variant="primary"
              type="submit"
              loading={submitting}
              className="auth-submit"
            >
              {strings.submit}
            </Button>
          </form>

          <p className="auth-footer">
            {strings.haveAccount} <Link to="/login">{strings.loginLink}</Link>
          </p>
        </Card>
      </main>
    </div>
  )
}
