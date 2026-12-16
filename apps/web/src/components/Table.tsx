import type { ReactNode } from 'react'
import './Table.css'

export interface TableColumn<T> {
  key: string
  header: string
  align?: 'start' | 'end'
  numeric?: boolean
  render: (row: T) => ReactNode
}

export type TableVariant = 'standard' | 'interactive' | 'selectable'

export interface TableProps<T> {
  caption?: string
  ariaLabel?: string
  columns: TableColumn<T>[]
  rows: T[]
  getRowKey: (row: T, index: number) => string
  variant?: TableVariant
  onRowClick?: (row: T) => void
  selectedKeys?: ReadonlySet<string>
  onToggleRow?: (key: string) => void
  onToggleAll?: () => void
  selectAllLabel?: string
  selectRowLabel?: (row: T) => string
  footer?: ReactNode
}

export function Table<T>({
  caption,
  ariaLabel,
  columns,
  rows,
  getRowKey,
  variant = 'standard',
  onRowClick,
  selectedKeys,
  onToggleRow,
  onToggleAll,
  selectAllLabel = 'Select all rows',
  selectRowLabel,
  footer,
}: TableProps<T>) {
  const selectable = variant === 'selectable'
  const interactive = variant === 'interactive'
  const allSelected =
    selectable &&
    rows.length > 0 &&
    rows.every((row, index) => selectedKeys?.has(getRowKey(row, index)))

  return (
    <div className="pl-table-wrap">
      <table
        className={`pl-table pl-table--${variant}`}
        aria-label={ariaLabel}
      >
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead>
          <tr>
            {selectable ? (
              <th className="pl-table__check" scope="col">
                <input
                  type="checkbox"
                  aria-label={selectAllLabel}
                  checked={allSelected}
                  onChange={() => onToggleAll?.()}
                />
              </th>
            ) : null}
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={
                  column.align === 'end' ? 'pl-table__cell--end' : undefined
                }
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const key = getRowKey(row, index)
            const isSelected = Boolean(selectedKeys?.has(key))

            return (
              <tr
                key={key}
                data-selected={isSelected || undefined}
                tabIndex={interactive && onRowClick ? 0 : undefined}
                onClick={
                  interactive && onRowClick ? () => onRowClick(row) : undefined
                }
                onKeyDown={
                  interactive && onRowClick
                    ? (event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          onRowClick(row)
                        }
                      }
                    : undefined
                }
              >
                {selectable ? (
                  <td className="pl-table__check">
                    <input
                      type="checkbox"
                      aria-label={
                        selectRowLabel ? selectRowLabel(row) : `Select row ${key}`
                      }
                      checked={isSelected}
                      onChange={() => onToggleRow?.(key)}
                    />
                  </td>
                ) : null}
                {columns.map((column) => (
                  <td
                    key={column.key}
                    data-label={column.header}
                    className={[
                      column.align === 'end' ? 'pl-table__cell--end' : '',
                      column.numeric ? 'tabular' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
      {footer ? <div className="pl-table-footer">{footer}</div> : null}
    </div>
  )
}
