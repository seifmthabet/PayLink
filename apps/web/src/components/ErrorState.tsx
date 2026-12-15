import { Button } from './Button'
import { XCircleIcon } from './Icons'
import { en } from '../i18n/en'
import './ErrorState.css'

interface ErrorStateProps {
  message: string
  title?: string
  retryLabel?: string
  onRetry?: () => void
}

export function ErrorState({
  message,
  title,
  retryLabel,
  onRetry,
}: ErrorStateProps) {
  return (
    <div className="error-state" role="alert">
      <div className="error-state__head">
        <span className="error-state__icon" aria-hidden="true">
          <XCircleIcon size={18} />
        </span>
        <div>
          <p className="error-state__title">
            {title ?? en.components.error.title}
          </p>
          <p className="error-state__message">{message}</p>
        </div>
      </div>
      {onRetry ? (
        <div className="error-state__action">
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {retryLabel ?? en.common.retry}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
