import { DomainValidationError } from '../../../common/errors/domain.error.js';

/** Longest value a customer may submit for one input field. Caps the work a regex can do. */
export const MAX_INPUT_VALUE_LENGTH = 200;

/** One input field of a service, reduced to what the check needs. */
export interface InputFieldRule {
  name: string;
  label: string;
  validationRegex: string;
  isRequired: boolean;
  minLength?: number | null;
  maxLength?: number | null;
}

export type InputViolationCode =
  'REQUIRED' | 'INVALID_FORMAT' | 'INVALID_TYPE' | 'TOO_LONG' | 'UNKNOWN_FIELD';

export interface InputViolation {
  field: string;
  code: InputViolationCode;
  message: string;
}

/**
 * Checks the input fields a customer submitted for a service (FR-7).
 *
 * Rules:
 * - every active required field must be present and not blank;
 * - an optional field may be missing, but if it is sent it must be valid;
 * - a value must be a string no longer than MAX_INPUT_VALUE_LENGTH;
 * - the WHOLE value must match the field's regex, so an admin pattern written
 *   without anchors (for example `\d{8}`) cannot accept "12345678abc";
 * - a field the service does not define is rejected, like a typo in a request.
 *
 * All problems are reported together so the customer can fix them in one go.
 */
export class SubmittedInputFields {
  static check(
    rules: readonly InputFieldRule[],
    submitted: unknown,
  ): InputViolation[] {
    if (!isPlainObject(submitted)) {
      return [
        {
          field: 'inputs',
          code: 'INVALID_TYPE',
          message: 'Input fields must be an object of name and value pairs',
        },
      ];
    }

    const violations: InputViolation[] = [];
    const knownNames = new Set(rules.map((rule) => rule.name));

    for (const key of Object.keys(submitted)) {
      if (!knownNames.has(key)) {
        violations.push({
          field: key,
          code: 'UNKNOWN_FIELD',
          message: `"${key}" is not an input field of this service`,
        });
      }
    }

    for (const rule of rules) {
      // hasOwn: a rule named "constructor" must not read Object.prototype.
      const value = Object.hasOwn(submitted, rule.name)
        ? submitted[rule.name]
        : undefined;

      if (value === undefined || value === null) {
        if (rule.isRequired) {
          violations.push(required(rule));
        }
        continue;
      }

      if (typeof value !== 'string') {
        violations.push({
          field: rule.name,
          code: 'INVALID_TYPE',
          message: `${rule.label} must be a string`,
        });
        continue;
      }

      if (rule.isRequired && value.trim().length === 0) {
        violations.push(required(rule));
        continue;
      }

      if (value.length > MAX_INPUT_VALUE_LENGTH) {
        violations.push({
          field: rule.name,
          code: 'TOO_LONG',
          message: `${rule.label} must be at most ${MAX_INPUT_VALUE_LENGTH} characters`,
        });
        continue;
      }

      if (rule.minLength != null && value.length < rule.minLength) {
        violations.push({
          field: rule.name,
          code: 'INVALID_FORMAT',
          message: `${rule.label} must be at least ${rule.minLength} characters`,
        });
        continue;
      }

      if (rule.maxLength != null && value.length > rule.maxLength) {
        violations.push({
          field: rule.name,
          code: 'TOO_LONG',
          message: `${rule.label} must be at most ${rule.maxLength} characters`,
        });
        continue;
      }

      if (!matchesWholeValue(rule.validationRegex, value)) {
        violations.push({
          field: rule.name,
          code: 'INVALID_FORMAT',
          message: `${rule.label} has an invalid format`,
        });
      }
    }

    return violations;
  }

  /** Throws one DomainValidationError that lists every violation. */
  static assertValid(
    rules: readonly InputFieldRule[],
    submitted: unknown,
  ): void {
    const violations = SubmittedInputFields.check(rules, submitted);

    if (violations.length > 0) {
      throw new DomainValidationError(
        'Some input fields are missing or invalid',
        'CATALOG_INVALID_INPUT_FIELDS',
        { violations },
      );
    }
  }
}

function required(rule: InputFieldRule): InputViolation {
  return {
    field: rule.name,
    code: 'REQUIRED',
    message: `${rule.label} is required`,
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Anchors the admin's pattern around a group so the whole value must match.
 * A stored pattern that cannot compile (it is validated on write, so only a
 * manual database edit can cause this) fails closed instead of crashing.
 */
function matchesWholeValue(pattern: string, value: string): boolean {
  try {
    return new RegExp(`^(?:${pattern})$`).test(value);
  } catch {
    return false;
  }
}
