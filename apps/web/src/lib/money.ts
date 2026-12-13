import { en } from '../i18n/en'

/**
 * Money is a decimal string everywhere in the app. Nothing here converts an
 * amount to `number`; maths runs on BigInt minor units so 0.10 + 0.20 is
 * exactly 0.30 and amounts beyond Number.MAX_SAFE_INTEGER stay exact.
 */
const AMOUNT_PATTERN = /^-?\d{1,18}(?:\.\d{1,2})?$/

interface Decimal {
  negative: boolean
  whole: string
  fraction: string
}

function parse(value: string): Decimal | null {
  const trimmed = value.trim()
  if (!AMOUNT_PATTERN.test(trimmed)) {
    return null
  }

  const negative = trimmed.startsWith('-')
  const unsigned = negative ? trimmed.slice(1) : trimmed
  const [whole = '', fraction = ''] = unsigned.split('.')

  return {
    negative,
    whole: whole.replace(/^0+(?=\d)/, '') || '0',
    fraction: fraction.padEnd(2, '0'),
  }
}

function toMinorUnits(value: string): bigint | null {
  const parsed = parse(value)
  if (!parsed) {
    return null
  }

  const minor = BigInt(parsed.whole) * 100n + BigInt(parsed.fraction)
  return parsed.negative ? -minor : minor
}

function fromMinorUnits(minor: bigint): string {
  const negative = minor < 0n
  const absolute = negative ? -minor : minor
  const whole = absolute / 100n
  const fraction = (absolute % 100n).toString().padStart(2, '0')
  return `${negative ? '-' : ''}${whole}.${fraction}`
}

/** True for a positive amount a user may submit (not zero, max two places). */
export function isValidAmount(value: string): boolean {
  const minor = toMinorUnits(value)
  return minor !== null && minor > 0n
}

/** Canonical `1234.50` form. Throws RangeError on malformed input. */
export function normalize(value: string): string {
  const minor = toMinorUnits(value)
  if (minor === null) {
    throw new RangeError(`Invalid money value: ${value}`)
  }
  return fromMinorUnits(minor)
}

/** Groups thousands and always renders two decimals; never uses floats. */
export function formatMoney(value: string): string {
  const parsed = parse(value)
  if (!parsed) {
    return value
  }

  const grouped = parsed.whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${parsed.negative ? '-' : ''}${grouped}.${parsed.fraction}`
}

export function formatEgp(value: string): string {
  return `${formatMoney(value)} ${en.common.currency}`
}

/** Compares two decimal strings by value. Throws RangeError on bad input. */
export function compareMoney(left: string, right: string): -1 | 0 | 1 {
  const a = toMinorUnits(left)
  const b = toMinorUnits(right)
  if (a === null || b === null) {
    throw new RangeError('compareMoney received an invalid money value')
  }
  if (a === b) return 0
  return a < b ? -1 : 1
}

export function addMoney(left: string, right: string): string {
  const a = toMinorUnits(left)
  const b = toMinorUnits(right)
  if (a === null || b === null) {
    throw new RangeError('addMoney received an invalid money value')
  }
  return fromMinorUnits(a + b)
}

export function subMoney(left: string, right: string): string {
  const a = toMinorUnits(left)
  const b = toMinorUnits(right)
  if (a === null || b === null) {
    throw new RangeError('subMoney received an invalid money value')
  }
  return fromMinorUnits(a - b)
}
