import { randomUUID } from 'node:crypto';
import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import {
  DomainError,
  type DomainErrorKind,
} from '../errors/domain.error.js';
import type {
  ApiErrorResponse,
  ApiValidationErrorItem,
} from './api-error-response.js';

const DOMAIN_ERROR_STATUS: Record<DomainErrorKind, number> = {
  VALIDATION: HttpStatus.UNPROCESSABLE_ENTITY,
  NOT_FOUND: HttpStatus.NOT_FOUND,
  CONFLICT: HttpStatus.CONFLICT,
  FORBIDDEN: HttpStatus.FORBIDDEN,
  UNAUTHORIZED: HttpStatus.UNAUTHORIZED,
  BAD_GATEWAY: HttpStatus.BAD_GATEWAY,
  RATE_LIMITED: HttpStatus.TOO_MANY_REQUESTS,
};

const STATUS_ERROR_CODES: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.METHOD_NOT_ALLOWED]: 'METHOD_NOT_ALLOWED',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'PAYLOAD_TOO_LARGE',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'UNPROCESSABLE_ENTITY',
  [HttpStatus.TOO_MANY_REQUESTS]: 'TOO_MANY_REQUESTS',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'INTERNAL_SERVER_ERROR',
  [HttpStatus.BAD_GATEWAY]: 'BAD_GATEWAY',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
};

function defaultErrorCode(status: number): string {
  return STATUS_ERROR_CODES[status] ?? `HTTP_${status}`;
}

function isValidationErrorItemArray(
  value: unknown,
): value is ApiValidationErrorItem[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as { field?: unknown }).field === 'string' &&
        typeof (item as { message?: unknown }).message === 'string',
    )
  );
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Normalizes all thrown HTTP and unexpected exceptions into a consistent JSON response body.
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      throw exception;
    }

    const { httpAdapter } = this.httpAdapterHost;
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<unknown>();
    const response = ctx.getResponse<unknown>();
    const path = String(httpAdapter.getRequestUrl(request) ?? '');
    const timestamp = new Date().toISOString();
    const requestId = this.requestIdOf(request, response);

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = this.formatHttpException(
        exception,
        status,
        timestamp,
        path,
        requestId,
      );
      httpAdapter.reply(response, body, status);
      return;
    }

    if (exception instanceof DomainError) {
      const status = DOMAIN_ERROR_STATUS[exception.kind];
      const body: ApiErrorResponse = {
        statusCode: status,
        code: exception.code,
        message: exception.message,
        timestamp,
        path,
        requestId,
        ...(exception.details ? { details: exception.details } : {}),
      };
      httpAdapter.reply(response, body, status);
      return;
    }

    this.logger.error(
      `Unhandled exception on ${path}`,
      exception instanceof Error ? exception.stack : String(exception),
    );

    const body: ApiErrorResponse = {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      timestamp,
      path,
      requestId,
    };

    httpAdapter.reply(response, body, HttpStatus.INTERNAL_SERVER_ERROR);
  }

  private requestIdOf(request: unknown, response: unknown): string {
    const record = request as {
      requestId?: unknown;
      headers?: Record<string, unknown>;
    };
    const incoming = record.headers?.['x-request-id'];
    const requestId =
      typeof record.requestId === 'string' && record.requestId.length > 0
        ? record.requestId
        : typeof incoming === 'string' && incoming.trim().length > 0
          ? incoming.trim()
          : randomUUID();

    const res = response as { setHeader?: (name: string, value: string) => void };
    if (typeof res?.setHeader === 'function') {
      res.setHeader('X-Request-Id', requestId);
    }
    return requestId;
  }

  private formatHttpException(
    exception: HttpException,
    status: number,
    timestamp: string,
    path: string,
    requestId: string,
  ): ApiErrorResponse {
    const rawResponse = exception.getResponse();

    if (typeof rawResponse === 'string') {
      return {
        statusCode: status,
        code: defaultErrorCode(status),
        message: rawResponse,
        timestamp,
        path,
        requestId,
      };
    }

    if (!isPlainRecord(rawResponse)) {
      return {
        statusCode: status,
        code: defaultErrorCode(status),
        message: exception.message || 'Request failed',
        timestamp,
        path,
        requestId,
      };
    }

    const rawCode = rawResponse.code;
    const rawErrorCode = rawResponse.errorCode;
    const rawMessage = rawResponse.message;
    const rawErrors = rawResponse.errors;
    const rawDetails = rawResponse.details;

    let code =
      typeof rawCode === 'string' && rawCode.length > 0
        ? rawCode
        : typeof rawErrorCode === 'string' && rawErrorCode.length > 0
          ? rawErrorCode.toUpperCase()
          : defaultErrorCode(status);

    let message = exception.message || 'Request failed';
    let errors: ApiValidationErrorItem[] | undefined =
      isValidationErrorItemArray(rawErrors) ? rawErrors : undefined;

    if (Array.isArray(rawMessage)) {
      if (!errors) {
        errors = rawMessage.map((item) => ({
          field: 'request',
          message: String(item),
        }));
      }
      if (status === HttpStatus.BAD_REQUEST) {
        code = typeof rawCode === 'string' ? rawCode : 'VALIDATION_ERROR';
        message = 'Request validation failed';
      } else {
        message = rawMessage.map(String).join('; ');
      }
    } else if (typeof rawMessage === 'string' && rawMessage.length > 0) {
      message = rawMessage;
    }

    const details = isPlainRecord(rawDetails) ? rawDetails : undefined;

    return {
      statusCode: status,
      code,
      message,
      timestamp,
      path,
      requestId,
      ...(errors ? { errors } : {}),
      ...(details ? { details } : {}),
    };
  }
}
