import { en } from '../../i18n/en'
import { compareMoney, isValidAmount } from '../../lib/money'
import type { AmountMode, BillerService, InputField } from '../../api/types'

const validation = en.pages.pay.validation

export function serviceAmountMode(
  service: Pick<BillerService, 'amountMode'> | undefined,
): AmountMode {
  return service?.amountMode === 'open' ? 'open' : 'fixed'
}

export function isOpenAmountService(
  service: Pick<BillerService, 'amountMode'> | undefined,
): boolean {
  return serviceAmountMode(service) === 'open'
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
  service: BillerService | undefined,
  values: Record<string, string>,
): Record<string, string> {
  const inputs: Record<string, string> = {}
  const fields = service?.inputFields ?? []
  if (fields.length === 0) {
    for (const [name, value] of Object.entries(values)) {
      const trimmed = value.trim()
      if (trimmed !== '') {
        inputs[name] = trimmed
      }
    }
    return inputs
  }
  for (const field of fields) {
    const trimmed = (values[field.name] ?? '').trim()
    if (trimmed !== '' || field.required) {
      inputs[field.name] = trimmed
    }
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
  customerId?: string
}

/** One key per payment intent: service, sorted inputs, amount, inquiry, customer. */
export function buildIntentFingerprint(parts: FingerprintParts): string {
  return [
    parts.serviceId,
    sortedInputFingerprint(parts.inputs),
    parts.amount,
    parts.inquiryId,
    parts.customerId ?? '',
  ].join('|')
}

export function isExpired(expiresAt: string | undefined): boolean {
  if (!expiresAt) return false
  const time = Date.parse(expiresAt)
  return Number.isFinite(time) && time <= Date.now()
}
