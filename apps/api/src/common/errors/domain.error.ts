export type DomainErrorKind =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'FORBIDDEN'
  | 'UNAUTHORIZED'
  | 'BAD_GATEWAY'
  | 'RATE_LIMITED';

/**
 * Framework-free base error for domain and application layers.
 * HTTP filters map `kind` to the corresponding transport status code.
 */
export class DomainError extends Error {
  constructor(
    public readonly kind: DomainErrorKind,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class DomainValidationError extends DomainError {
  constructor(
    message: string,
    code = 'VALIDATION_ERROR',
    details?: Record<string, unknown>,
  ) {
    super('VALIDATION', code, message, details);
  }
}

export class EntityNotFoundError extends DomainError {
  constructor(
    message: string,
    code = 'NOT_FOUND',
    details?: Record<string, unknown>,
  ) {
    super('NOT_FOUND', code, message, details);
  }
}

export class ConflictDomainError extends DomainError {
  constructor(
    message: string,
    code = 'CONFLICT',
    details?: Record<string, unknown>,
  ) {
    super('CONFLICT', code, message, details);
  }
}

export class ForbiddenDomainError extends DomainError {
  constructor(
    message: string,
    code = 'FORBIDDEN',
    details?: Record<string, unknown>,
  ) {
    super('FORBIDDEN', code, message, details);
  }
}

export class UnauthorizedDomainError extends DomainError {
  constructor(
    message: string,
    code = 'UNAUTHORIZED',
    details?: Record<string, unknown>,
  ) {
    super('UNAUTHORIZED', code, message, details);
  }
}

export class ExternalGatewayError extends DomainError {
  constructor(
    message: string,
    code = 'BAD_GATEWAY',
    details?: Record<string, unknown>,
  ) {
    super('BAD_GATEWAY', code, message, details);
  }
}

export class RateLimitExceededError extends DomainError {
  constructor(
    message = 'Too many requests. Please try again later.',
    code = 'RATE_LIMITED',
    details?: Record<string, unknown>,
  ) {
    super('RATE_LIMITED', code, message, details);
  }
}
