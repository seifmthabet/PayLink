import './Spinner.css'
import { en } from '../i18n/en'

export type SpinnerSize = 'sm' | 'md'

interface SpinnerProps {
  size?: SpinnerSize
  label?: string
  /** Hide the spinner from assistive tech when a parent already announces work. */
  decorative?: boolean
}

export function Spinner({ size = 'md', label, decorative = false }: SpinnerProps) {
  const className = `spinner spinner--${size}`

  if (decorative) {
    return <span className={className} aria-hidden="true" />
  }

  return (
    <span
      className={className}
      role="status"
      aria-label={label ?? en.common.loading}
    />
  )
}
