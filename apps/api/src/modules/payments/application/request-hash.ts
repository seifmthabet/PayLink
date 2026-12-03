import { createHash } from 'node:crypto';

export interface RequestFingerprint {
  readonly method: string;
  readonly path: string;
  readonly body?: unknown;
}

/**
 * Recursively sorts object keys so that logically identical requests produce
 * the same hash regardless of JSON property order. Arrays keep their order.
 */
function canonicalize(value: unknown): unknown {
  if (value === undefined) {
    return null;
  }

  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => canonicalize(item));
  }

  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    sorted[key] = canonicalize(record[key]);
  }
  return sorted;
}

/**
 * Hashes the parts of a request that define its identity for idempotency.
 * A missing body and an explicit `null` body hash the same.
 */
export function computeRequestHash(input: RequestFingerprint): string {
  const payload = JSON.stringify({
    method: input.method.toUpperCase(),
    path: input.path,
    body: canonicalize(input.body),
  });

  return createHash('sha256').update(payload, 'utf8').digest('hex');
}
