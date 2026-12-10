import { DomainValidationError } from '../../../common/errors/domain.error.js';

export const AUDIT_ACTOR_TYPES = ['USER', 'ADMIN', 'SYSTEM'] as const;

export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number];

export const MAX_AUDIT_ACTION_LENGTH = 100;
export const MAX_AUDIT_ENTITY_TYPE_LENGTH = 50;
export const MAX_AUDIT_ENTITY_ID_LENGTH = 500;
export const MAX_AUDIT_ACTOR_ID_LENGTH = 200;
export const MAX_AUDIT_REASON_LENGTH = 500;
export const MAX_AUDIT_CORRELATION_ID_LENGTH = 128;
export const MAX_AUDIT_DETAILS_BYTES = 64 * 1024;
export const MAX_AUDIT_DETAILS_DEPTH = 10;

const ACTION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

const SENSITIVE_KEY_NAMES = new Set([
  'password',
  'passwordhash',
  'passcode',
  'pin',
  'secret',
  'clientsecret',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'token',
  'apikey',
  'privatekey',
  'authorization',
  'cookie',
  'setcookie',
  'cvv',
  'cvc',
  'cardnumber',
  'pan',
]);

const SENSITIVE_VALUE_PATTERNS: readonly RegExp[] = [
  /\$scrypt\$/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /^Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/i,
];

/**
 * General-purpose auditable event envelope.
 *
 * `entityId` is text so modules with UUIDs, text account ids, or composite
 * identifiers can share one append-only audit trail.
 */
export interface AuditEvent {
  /** Stable, namespaced event identifier, e.g. "account.customer.registered". */
  action: string;
  entityType: string;
  entityId: string;
  /** Authenticated principal id, or null for system/unauthenticated actions. */
  actorId: string | null;
  /** Actor classification; defaults to USER when actorId is set, else SYSTEM. */
  actorType?: AuditActorType;
  /** Optional general reason; required when the operation mandates justification. */
  reason?: string | null;
  /** Event-specific structured metadata. Must never contain secrets. */
  details?: Record<string, unknown>;
  /** Optional identifier linking related audit events across modules. */
  correlationId?: string | null;
}

export interface AuditRecordOptions {
  /** Enforce that a non-empty `reason` is supplied for this operation. */
  readonly requireReason?: boolean;
}

export interface NormalizedAuditEvent {
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly actorId: string | null;
  readonly actorType: AuditActorType;
  readonly reason: string | null;
  readonly details: Record<string, unknown>;
  readonly correlationId: string | null;
}

/**
 * Validates and normalizes the common audit envelope, enforcing required
 * identifiers, optional/mandatory reason rules, and sensitive-data guards.
 */
export function normalizeAndValidateAuditEvent(
  event: AuditEvent,
  options: AuditRecordOptions = {},
): NormalizedAuditEvent {
  if (!isPlainRecord(event)) {
    throw new DomainValidationError(
      'Audit event must be a plain object.',
      'AUDIT_EVENT_INVALID',
    );
  }

  const action = requireBoundedText(
    event.action,
    'action',
    MAX_AUDIT_ACTION_LENGTH,
    'AUDIT_INVALID_ACTION',
  );
  if (!ACTION_PATTERN.test(action)) {
    throw new DomainValidationError(
      'Audit action must be a stable identifier without whitespace.',
      'AUDIT_INVALID_ACTION',
    );
  }

  const entityType = requireBoundedText(
    event.entityType,
    'entityType',
    MAX_AUDIT_ENTITY_TYPE_LENGTH,
    'AUDIT_INVALID_ENTITY_TYPE',
  );

  const entityId = requireBoundedText(
    event.entityId,
    'entityId',
    MAX_AUDIT_ENTITY_ID_LENGTH,
    'AUDIT_INVALID_ENTITY_ID',
  );

  const actorId = normalizeOptionalText(
    event.actorId,
    'actorId',
    MAX_AUDIT_ACTOR_ID_LENGTH,
    'AUDIT_INVALID_ACTOR_ID',
  );

  const actorType = event.actorType ?? (actorId !== null ? 'USER' : 'SYSTEM');
  if (!AUDIT_ACTOR_TYPES.includes(actorType)) {
    throw new DomainValidationError(
      `Audit actorType must be one of: ${AUDIT_ACTOR_TYPES.join(', ')}.`,
      'AUDIT_INVALID_ACTOR_TYPE',
    );
  }

  if ((actorType === 'USER' || actorType === 'ADMIN') && actorId === null) {
    throw new DomainValidationError(
      `An authenticated actorId is required for ${actorType} audit events.`,
      'AUDIT_ACTOR_ID_REQUIRED',
    );
  }

  const reason = normalizeOptionalText(
    event.reason,
    'reason',
    MAX_AUDIT_REASON_LENGTH,
    'AUDIT_INVALID_REASON',
  );

  if (options.requireReason && reason === null) {
    throw new DomainValidationError(
      'A non-empty reason is required for this auditable operation.',
      'AUDIT_REASON_REQUIRED',
    );
  }

  const correlationId = normalizeOptionalText(
    event.correlationId,
    'correlationId',
    MAX_AUDIT_CORRELATION_ID_LENGTH,
    'AUDIT_INVALID_CORRELATION_ID',
  );

  const details = validateDetails(event.details);

  return {
    action,
    entityType,
    entityId,
    actorId,
    actorType,
    reason,
    details,
    correlationId,
  };
}

function requireBoundedText(
  value: unknown,
  field: string,
  maxLength: number,
  code: string,
): string {
  if (typeof value !== 'string') {
    throw new DomainValidationError(
      `Audit ${field} must be a non-empty string.`,
      code,
    );
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new DomainValidationError(
      `Audit ${field} must not be empty.`,
      code,
    );
  }
  if (trimmed.length > maxLength) {
    throw new DomainValidationError(
      `Audit ${field} cannot exceed ${maxLength} characters.`,
      code,
    );
  }
  return trimmed;
}

function normalizeOptionalText(
  value: unknown,
  field: string,
  maxLength: number,
  code: string,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  return requireBoundedText(value, field, maxLength, code);
}

function validateDetails(raw: unknown): Record<string, unknown> {
  if (raw === undefined) {
    return {};
  }
  if (!isPlainRecord(raw)) {
    throw new DomainValidationError(
      'Audit details must be a plain object.',
      'AUDIT_INVALID_DETAILS',
    );
  }

  const seen = new WeakSet<object>();
  inspectValue(raw, 0, seen, 'details');

  let serialized: string;
  try {
    serialized = JSON.stringify(raw);
  } catch {
    throw new DomainValidationError(
      'Audit details must be JSON-serializable.',
      'AUDIT_INVALID_DETAILS',
    );
  }

  if (Buffer.byteLength(serialized, 'utf8') > MAX_AUDIT_DETAILS_BYTES) {
    throw new DomainValidationError(
      `Audit details cannot exceed ${MAX_AUDIT_DETAILS_BYTES} bytes.`,
      'AUDIT_DETAILS_TOO_LARGE',
    );
  }

  return raw;
}

function inspectValue(
  value: unknown,
  depth: number,
  seen: WeakSet<object>,
  path: string,
): void {
  if (depth > MAX_AUDIT_DETAILS_DEPTH) {
    throw new DomainValidationError(
      `Audit details exceed maximum nesting depth of ${MAX_AUDIT_DETAILS_DEPTH}.`,
      'AUDIT_INVALID_DETAILS',
    );
  }

  if (
    value === null ||
    value === undefined ||
    typeof value === 'boolean'
  ) {
    return;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new DomainValidationError(
        `Audit details contain a non-finite number at "${path}".`,
        'AUDIT_INVALID_DETAILS',
      );
    }
    return;
  }

  if (typeof value === 'string') {
    if (SENSITIVE_VALUE_PATTERNS.some((pattern) => pattern.test(value))) {
      throw new DomainValidationError(
        `Audit details contain sensitive credential data at "${path}".`,
        'AUDIT_SENSITIVE_DATA_FORBIDDEN',
      );
    }
    return;
  }

  if (typeof value !== 'object') {
    throw new DomainValidationError(
      `Audit details contain unsupported type "${typeof value}" at "${path}".`,
      'AUDIT_INVALID_DETAILS',
    );
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new DomainValidationError(
        `Audit details contain an invalid Date at "${path}".`,
        'AUDIT_INVALID_DETAILS',
      );
    }
    return;
  }

  if (seen.has(value)) {
    throw new DomainValidationError(
      'Audit details must not contain circular references.',
      'AUDIT_INVALID_DETAILS',
    );
  }
  seen.add(value);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      inspectValue(value[i], depth + 1, seen, `${path}[${i}]`);
    }
    return;
  }

  if (!isPlainRecord(value)) {
    throw new DomainValidationError(
      `Audit details contain a non-plain object at "${path}".`,
      'AUDIT_INVALID_DETAILS',
    );
  }

  for (const [key, entryValue] of Object.entries(value)) {
    const normalizedKey = key.replace(/[_-]/g, '').toLowerCase();
    if (SENSITIVE_KEY_NAMES.has(normalizedKey)) {
      throw new DomainValidationError(
        `Audit details must not include sensitive field "${key}".`,
        'AUDIT_SENSITIVE_DATA_FORBIDDEN',
      );
    }
    inspectValue(entryValue, depth + 1, seen, `${path}.${key}`);
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as object | null;
  return proto === Object.prototype || proto === null;
}
