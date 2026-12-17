import { DomainValidationError } from '../../../common/errors/domain.error.js';

export function requireIdempotencyKeyHeader(
  idempotencyKey: string | undefined,
): string {
  const key = idempotencyKey?.trim();
  if (!key) {
    throw new DomainValidationError(
      'An Idempotency-Key header is required.',
      'PAYMENT_IDEMPOTENCY_KEY_REQUIRED',
    );
  }
  if (key.length > 200) {
    throw new DomainValidationError(
      'The Idempotency-Key cannot exceed 200 characters.',
      'PAYMENT_IDEMPOTENCY_KEY_TOO_LONG',
    );
  }
  return key;
}
