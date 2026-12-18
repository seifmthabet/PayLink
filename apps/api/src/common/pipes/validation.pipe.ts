import {
  HttpStatus,
  StandardSchemaValidationPipe,
  UnprocessableEntityException,
  ValidationPipe,
  type ValidationError,
} from '@nestjs/common';
import type { ApiValidationErrorItem } from '../filters/api-error-response.js';

export function flattenValidationErrors(
  errors: ValidationError[],
  parentPath = '',
): ApiValidationErrorItem[] {
  const items: ApiValidationErrorItem[] = [];

  for (const error of errors) {
    const field = parentPath
      ? `${parentPath}.${error.property}`
      : error.property;

    if (error.constraints) {
      for (const message of Object.values(error.constraints)) {
        items.push({ field, message });
      }
    }

    if (error.children && error.children.length > 0) {
      items.push(...flattenValidationErrors(error.children, field));
    }
  }

  return items;
}

function formatIssuePath(path: unknown): string {
  if (!Array.isArray(path) || path.length === 0) return 'request';
  return path
    .map((segment: unknown) => {
      if (
        segment !== null &&
        typeof segment === 'object' &&
        'key' in segment
      ) {
        return String((segment as { key: unknown }).key);
      }
      return String(segment);
    })
    .join('.');
}

/**
 * Shared request validation pipe for Standard Schema controller parameters.
 * Validation failures use 422 with the same `VALIDATION_ERROR` envelope as the
 * global class-validator pipe, while malformed JSON and auth errors keep their
 * own status codes.
 */
export function createRequestValidationPipe(): StandardSchemaValidationPipe {
  return new StandardSchemaValidationPipe({
    errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
    exceptionFactory: (issues) =>
      new UnprocessableEntityException({
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        errors: issues.map((issue) => ({
          field: formatIssuePath(issue.path),
          message:
            typeof issue.message === 'string' && issue.message.length > 0
              ? issue.message
              : 'Invalid value',
        })),
      }),
  });
}

export function createGlobalValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) =>
      new UnprocessableEntityException({
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        errors: flattenValidationErrors(errors),
      }),
  });
}
