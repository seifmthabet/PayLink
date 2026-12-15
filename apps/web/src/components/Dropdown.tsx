import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronDownIcon } from './Icons'
import './Dropdown.css'

export interface DropdownOption {
  id: string
  label: string
  onSelect: () => void
  tone?: 'default' | 'danger'
  icon?: ReactNode
}

interface DropdownProps {
  triggerLabel: string
  items: DropdownOption[]
  align?: 'start' | 'end'
}

export function Dropdown({
  triggerLabel,
  items,
  align = 'end',
}: DropdownProps) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return

    const handleClickOutside = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [open])

  return (
    <div className="dropdown" ref={rootRef}>
      <button
        type="button"
        className="btn btn--secondary btn--sm dropdown__trigger"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{triggerLabel}</span>
        <ChevronDownIcon size={14} />
      </button>

      {open ? (
        <ul
          id={menuId}
          className={`dropdown__menu dropdown__menu--${align}`}
          role="menu"
        >
          {items.map((item) => (
            <li key={item.id} role="none">
              <button
                type="button"
                role="menuitem"
                className={[
                  'dropdown__item',
                  item.tone === 'danger' ? 'dropdown__item--danger' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => {
                  setOpen(false)
                  item.onSelect()
                }}
              >
                {item.icon ? (
                  <span className="dropdown__itemIcon" aria-hidden="true">
                    {item.icon}
                  </span>
                ) : null}
                <span>{item.label}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
