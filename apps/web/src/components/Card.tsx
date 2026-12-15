import type { ComponentPropsWithRef, ReactNode } from 'react'
import './Card.css'

export type CardVariant =
  | 'default'
  | 'elevated'
  | 'action'
  | 'interactive'
  | 'sand'

export interface CardProps extends ComponentPropsWithRef<'div'> {
  variant?: CardVariant
  selected?: boolean
  padding?: 'sm' | 'md' | 'lg'
  children: ReactNode
}

/**
 * Tonal surface card with 1px hairline border and subtle ambient shadow
 * reserved for elevated panels.
 */
export function Card({
  variant = 'default',
  selected = false,
  padding = 'md',
  className,
  children,
  ref,
  ...rest
}: CardProps) {
  const classes = [
    'card',
    `card--${variant}`,
    `card--pad-${padding}`,
    selected ? 'card--selected' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div {...rest} ref={ref} className={classes}>
      {children}
    </div>
  )
}
