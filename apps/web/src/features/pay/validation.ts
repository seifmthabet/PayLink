import { en } from '../../i18n/en'
import { compareMoney, isValidAmount, normalize } from '../../lib/money'
import type { BillerService, InputField } from '../../api/types'

const validation = en.pages.pay.validation

/**
 * The catalog does not expose a bill-vs-top-up category. The seeded top-up
 * biller is TOPUPNET; its amount travels as a biller input named `amount`.
 */
const TOP_UP_BILLER_CODES = new Set(['TOPUPNET'])

export function isTopUpBiller(billerCode: string | undefined): boolean {
  return Boolean(billerCode && TOP_UP_BILLER_CODES.has(billerCode.toUpperCase()))
}

function matchesPattern(pattern: string, value: string): boolean {
  try {
    return new RegExp(pattern).test(value)
  } catch {
    return true
  }
}

export function validateInputField(
  field: InputField,
  rawValue: string,
): string | undefined {
  const value = rawValue.trim()

  if (!value) {
    return field.required ? validation.required : undefined
  }
  if (field.type === 'number' && !/^\d+$/.test(value)) {
    return validation.numeric
  }

  const rules = field.validation
  if (rules?.minLength !== undefined && value.length < rules.minLength) {
    return validation.tooShort(rules.minLength)
  }
  if (rules?.maxLength !== undefined && value.length > rules.maxLength) {
    return validation.tooLong(rules.maxLength)
  }
  if (rules?.pattern && !matchesPattern(rules.pattern, value)) {
    return validation.pattern
  }

  return undefined
}

export function validateServiceInputs(
  service: BillerService,
  values: Record<string, string>,
): Record<string, string> {
  const errors: Record<string, string> = {}

  for (const field of service.inputFields ?? []) {
    const error = validateInputField(field, values[field.name] ?? '')
    if (error) {
      errors[field.name] = error
    }
  }

  return errors
}

export function validateAmount(
  service: BillerService,
  rawAmount: string,
): string | undefined {
  const amount = rawAmount.trim()
  if (!isValidAmount(amount)) {
    return validation.amount
  }

  try {
    if (service.minAmount && compareMoney(amount, service.minAmount) < 0) {
      return validation.amountMin
    }
    if (service.maxAmount && compareMoney(amount, service.maxAmount) > 0) {
      return validation.amountMax
    }
  } catch {
    return validation.amount
  }

  return undefined
}

export function buildCustomerInputs(
  values: Record<string, string>,
  rawAmount: string,
  topUp: boolean,
): Record<string, string> {
  const inputs: Record<string, string> = {}
  for (const [name, value] of Object.entries(values)) {
    inputs[name] = value.trim()
  }
  if (topUp) {
    inputs.amount = normalize(rawAmount.trim())
  }
  return inputs
}

export function sortedInputFingerprint(
  inputs: Record<string, string>,
): string {
  return Object.keys(inputs)
    .sort()
    .map((key) => `${key}=${inputs[key]}`)
    .join('&')
}

export interface FingerprintParts {
  serviceId: string
  inputs: Record<string, string>
  amount: string
  inquiryId: string
}

/** One key per payment intent: service, sorted inputs, amount, inquiry. */
export function buildIntentFingerprint(parts: FingerprintParts): string {
  return [
    parts.serviceId,
    sortedInputFingerprint(parts.inputs),
    parts.amount,
    parts.inquiryId,
  ].join('|')
}

export function isExpired(expiresAt: string | undefined): boolean {
  if (!expiresAt) return false
  const time = Date.parse(expiresAt)
  return Number.isFinite(time) && time <= Date.now()
}
