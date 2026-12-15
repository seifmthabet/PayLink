import type { ReactNode } from 'react'
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ClockIcon,
  InfoCircleIcon,
  UnknownCircleIcon,
  XCircleIcon,
} from './Icons'
import './Tag.css'

export type TagTone = 'gray' | 'green' | 'red' | 'yellow' | 'blue' | 'unknown'

interface TagProps {
  tone?: TagTone
  icon?: ReactNode
  hideDefaultIcon?: boolean
  children: ReactNode
}

function defaultIconForTone(tone: TagTone): ReactNode {
  switch (tone) {
    case 'green':
      return <CheckCircleIcon size={13} />
    case 'red':
      return <XCircleIcon size={13} />
    case 'yellow':
      return <AlertTriangleIcon size={13} />
    case 'blue':
      return <ClockIcon size={13} />
    case 'unknown':
      return <UnknownCircleIcon size={13} />
    case 'gray':
    default:
      return <InfoCircleIcon size={13} />
  }
}

export function Tag({
  tone = 'gray',
  icon,
  hideDefaultIcon = false,
  children,
}: TagProps) {
  const renderedIcon = hideDefaultIcon ? null : (icon ?? defaultIconForTone(tone))

  return (
    <span className={`tag tag--${tone}`}>
      {renderedIcon ? (
        <span className="tag__icon" aria-hidden="true">
          {renderedIcon}
        </span>
      ) : null}
      {children}
    </span>
  )
}
