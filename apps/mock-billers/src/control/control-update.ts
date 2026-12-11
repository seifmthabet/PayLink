import { MAX_DELAY_MS, type ControlUpdate } from './control-state.js';

export type ParsedControlUpdate =
  | { readonly ok: true; readonly value: ControlUpdate }
  | { readonly ok: false; readonly errors: string[] };

/** A failure code: letters, digits, dot, dash and underscore, up to 64 characters. */
const FAIL_WITH_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;

/**
 * Checks the body of `POST /__control`. Unknown keys are rejected, like a typo
 * in a test ("delayMS"), so a mistake never passes silently. All problems are
 * reported together.
 */
export function parseControlUpdate(body: unknown): ParsedControlUpdate {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, errors: ['The body must be a JSON object'] };
  }

  const value: ControlUpdate = {};
  const errors: string[] = [];

  for (const [key, raw] of Object.entries(body as Record<string, unknown>)) {
    switch (key) {
      case 'delayMs':
        if (
          typeof raw === 'number' &&
          Number.isInteger(raw) &&
          raw >= 0 &&
          raw <= MAX_DELAY_MS
        ) {
          value.delayMs = raw;
        } else {
          errors.push(`delayMs must be an integer from 0 to ${MAX_DELAY_MS}`);
        }
        break;

      case 'failWith':
        if (raw === null || (typeof raw === 'string' && FAIL_WITH_PATTERN.test(raw))) {
          value.failWith = raw;
        } else {
          errors.push(
            'failWith must be null or a code of 1 to 64 letters, digits, dots, dashes or underscores',
          );
        }
        break;

      case 'duplicateCallback':
        if (typeof raw === 'boolean') {
          value.duplicateCallback = raw;
        } else {
          errors.push('duplicateCallback must be true or false');
        }
        break;

      default:
        errors.push(`"${key}" is not a control setting`);
    }
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value };
}
