const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

const dateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

function toDate(value: string | undefined | null): Date | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatPaymentDate(value: string | undefined | null): string {
  const date = toDate(value)
  return date ? dateFormatter.format(date) : ''
}

export function formatPaymentDateTime(
  value: string | undefined | null,
): string {
  const date = toDate(value)
  return date ? dateTimeFormatter.format(date) : ''
}

export function formatCheckedTime(value: number | null): string {
  return value === null ? '' : timeFormatter.format(new Date(value))
}

/** "prepaid" -> "Prepaid", used when only a service code is available. */
export function humanizeCode(code: string | undefined): string {
  if (!code) return ''
  return code
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}
