import type { ReactNode } from 'react'
import './PageTitle.css'

interface PageTitleProps {
  title: string
  description?: string
  actions?: ReactNode
}

export function PageTitle({ title, description, actions }: PageTitleProps) {
  return (
    <header className="page-title">
      <div className="page-title__text">
        <h1 className="page-title__heading">{title}</h1>
        {description ? (
          <p className="page-title__description">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="page-title__actions">{actions}</div> : null}
    </header>
  )
}
