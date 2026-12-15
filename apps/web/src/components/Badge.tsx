import './Badge.css'

export type BadgeTone = 'primary' | 'success' | 'warning' | 'error' | 'neutral' | 'unknown'

export interface NumericBadgeProps {
  count: number
  max?: number
  tone?: BadgeTone
  label?: string
}

/**
 * Numeric badge for counts (e.g., pending items or alerts).
 */
export function NumericBadge({
  count,
  max = 99,
  tone = 'primary',
  label,
}: NumericBadgeProps) {
  const display = count > max ? `${max}+` : String(count)
  return (
    <span
      className={`badge-numeric badge--${tone} tabular`}
      aria-label={label}
    >
      {display}
    </span>
  )
}

export interface DotBadgeProps {
  tone?: BadgeTone
  label?: string
}

/**
 * Dot badge paired with a label or status context; never relies on colour alone
 * when an accessible label is provided.
 */
export function DotBadge({ tone = 'primary', label }: DotBadgeProps) {
  return (
    <span className="badge-dot-wrap">
      <span className={`badge-dot badge-dot--${tone}`} aria-hidden="true" />
      {label ? <span className="badge-dot__label">{label}</span> : null}
    </span>
  )
}
