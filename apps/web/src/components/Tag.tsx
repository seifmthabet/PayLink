import type { ReactNode } from 'react'
import './Tag.css'

export type TagTone = 'gray' | 'green' | 'red' | 'yellow' | 'blue'

interface TagProps {
  tone?: TagTone
  children: ReactNode
}

export function Tag({ tone = 'gray', children }: TagProps) {
  return <span className={`tag tag--${tone}`}>{children}</span>
}
