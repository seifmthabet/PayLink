import {
  BadRequestException,
  HttpStatus,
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

export function createGlobalValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) =>
      new BadRequestException({
        statusCode: HttpStatus.BAD_REQUEST,
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        errors: flattenValidationErrors(errors),
      }),
  });
}
