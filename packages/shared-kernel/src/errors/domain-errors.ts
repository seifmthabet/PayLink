export type DomainErrorKind =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'FORBIDDEN'
  | 'UNAUTHORIZED'
  | 'BAD_GATEWAY'
  | 'RATE_LIMITED';

export interface DomainErrorOptions extends ErrorOptions {
  readonly kind?: DomainErrorKind;
  readonly details?: Record<string, unknown>;
}

/**
 * Framework-free base error for domain and application layers.
 * HTTP filters map `kind` to the corresponding transport status code.
 */
export abstract class DomainError extends Error {
  abstract readonly code: string;
  readonly kind: DomainErrorKind;
  readonly details?: Record<string, unknown>;

  protected constructor(message: string, options?: DomainErrorOptions) {
    super(message, options);
    this.name = new.target.name;
    this.kind = options?.kind ?? 'VALIDATION';
    this.details = options?.details;
  }
}

export class DomainValidationError extends DomainError {
  constructor(
    message: string,
    public readonly code = 'VALIDATION_ERROR',
    details?: Record<string, unknown>,
  ) {
    super(message, { kind: 'VALIDATION', details });
  }
}

export class EntityNotFoundError extends DomainError {
  constructor(
    message: string,
    public readonly code = 'NOT_FOUND',
    details?: Record<string, unknown>,
  ) {
    super(message, { kind: 'NOT_FOUND', details });
  }
}

export class ConflictDomainError extends DomainError {
  constructor(
    message: string,
    public readonly code = 'CONFLICT',
    details?: Record<string, unknown>,
  ) {
    super(message, { kind: 'CONFLICT', details });
  }
}

export class ForbiddenDomainError extends DomainError {
  constructor(
    message: string,
    public readonly code = 'FORBIDDEN',
    details?: Record<string, unknown>,
  ) {
    super(message, { kind: 'FORBIDDEN', details });
  }
}

export class UnauthorizedDomainError extends DomainError {
  constructor(
    message: string,
    public readonly code = 'UNAUTHORIZED',
    details?: Record<string, unknown>,
  ) {
    super(message, { kind: 'UNAUTHORIZED', details });
  }
}

export class ExternalGatewayError extends DomainError {
  constructor(
    message: string,
    public readonly code = 'BAD_GATEWAY',
    details?: Record<string, unknown>,
  ) {
    super(message, { kind: 'BAD_GATEWAY', details });
  }
}

export class RateLimitExceededError extends DomainError {
  constructor(
    message = 'Too many requests. Please try again later.',
    public readonly code = 'RATE_LIMITED',
    details?: Record<string, unknown>,
  ) {
    super(message, { kind: 'RATE_LIMITED', details });
  }
}
