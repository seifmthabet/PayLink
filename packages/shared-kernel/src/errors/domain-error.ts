/**
 * Base class for expected, domain-level failures.
 *
 * Domain errors carry a stable machine-readable `code` so callers can map them
 * to transport-specific responses without parsing messages.
 */
export abstract class DomainError extends Error {
  abstract readonly code: string;

  protected constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}
