import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Field } from '../../components/Field'
import { XCircleIcon } from '../../components/Icons'
import { PageTitle } from '../../components/PageTitle'
import { userMessage } from '../../api/errors'
import { en } from '../../i18n/en'
import { canAccessPath, homeForRole } from './roles'
import { useAuth } from './useAuth'
import './auth.css'

const strings = en.pages.login

interface LocationState {
  from?: unknown
}

function redirectTarget(state: unknown): string | null {
  if (typeof state !== 'object' || state === null) return null
  const from = (state as LocationState).from
  if (typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//')) {
    return null
  }
  return from
}

export function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)

    if (!identifier.trim() || !password) {
      setFormError(strings.required)
      return
    }

    setSubmitting(true)
    try {
      const user = await login({
        identifier: identifier.trim(),
        password,
      })
      const requested = redirectTarget(location.state)
      const target =
        requested && canAccessPath(user.role, requested)
          ? requested
          : homeForRole(user.role)
      navigate(target, { replace: true })
    } catch (error) {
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
              label={strings.identifier}
              name="identifier"
              autoComplete="username"
              hint={strings.identifierHint}
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              disabled={submitting}
            />
            <Field
              label={strings.password}
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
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
            {strings.noAccount}{' '}
            <Link to="/register">{strings.registerLink}</Link>
          </p>
        </Card>
      </main>
    </div>
  )
}
