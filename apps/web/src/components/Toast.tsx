import {
  CheckCircleIcon,
  CloseIcon,
  InfoCircleIcon,
  XCircleIcon,
} from './Icons'
import { en } from '../i18n/en'
import './Toast.css'

export type ToastTone = 'info' | 'success' | 'danger'

interface ToastProps {
  message: string
  tone?: ToastTone
  onDismiss?: () => void
}

function toastIcon(tone: ToastTone) {
  if (tone === 'success') return <CheckCircleIcon size={18} />
  if (tone === 'danger') return <XCircleIcon size={18} />
  return <InfoCircleIcon size={18} />
}

export function Toast({ message, tone = 'info', onDismiss }: ToastProps) {
  return (
    <div
      className={`toast toast--${tone}`}
      role="status"
      aria-live="polite"
    >
      <span className="toast__icon" aria-hidden="true">
        {toastIcon(tone)}
      </span>
      <p className="toast__message">{message}</p>
      {onDismiss ? (
        <button
          type="button"
          className="toast__close"
          onClick={onDismiss}
          aria-label={en.common.dismiss}
        >
          <CloseIcon size={14} />
        </button>
      ) : null}
    </div>
  )
}
