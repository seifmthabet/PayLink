import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRightIcon } from './Icons'
import './Breadcrumbs.css'

export interface BreadcrumbItem {
  label: string
  to?: string
}

interface BreadcrumbsProps {
  items: BreadcrumbItem[]
  ariaLabel?: string
}

export function Breadcrumbs({
  items,
  ariaLabel = 'Breadcrumb',
}: BreadcrumbsProps) {
  if (items.length === 0) return null

  return (
    <nav className="breadcrumbs" aria-label={ariaLabel}>
      <ol className="breadcrumbs__list">
        {items.map((item, index) => {
          const isLast = index === items.length - 1
          return (
            <Fragment key={`${item.label}-${index}`}>
              <li className="breadcrumbs__item">
                {item.to && !isLast ? (
                  <Link className="breadcrumbs__link" to={item.to}>
                    {item.label}
                  </Link>
                ) : (
                  <span
                    className="breadcrumbs__current"
                    aria-current={isLast ? 'page' : undefined}
                  >
                    {item.label}
                  </span>
                )}
              </li>
              {!isLast ? (
                <li className="breadcrumbs__sep" aria-hidden="true">
                  <ChevronRightIcon size={14} />
                </li>
              ) : null}
            </Fragment>
          )
        })}
      </ol>
    </nav>
  )
}
