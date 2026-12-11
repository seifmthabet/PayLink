import { en } from '../i18n/en'
import './Toast.css'

export type ToastTone = 'info' | 'success' | 'danger'

interface ToastProps {
  message: string
  tone?: ToastTone
  onDismiss?: () => void
}

export function Toast({ message, tone = 'info', onDismiss }: ToastProps) {
  return (
    <div
      className={`toast toast--${tone}`}
      role="status"
      aria-live="polite"
    >
      <p className="toast__message">{message}</p>
      {onDismiss ? (
        <button
          type="button"
          className="toast__close"
          onClick={onDismiss}
          aria-label={en.common.dismiss}
        >
          ×
        </button>
      ) : null}
    </div>
  )
}
