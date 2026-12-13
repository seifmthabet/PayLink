import { Button } from './Button'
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
      <p className="error-state__title">{title ?? en.components.error.title}</p>
      <p className="error-state__message">{message}</p>
      {onRetry ? (
        <div className="error-state__action">
          <Button variant="ghost" onClick={onRetry}>
            {retryLabel ?? en.common.retry}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
