import {
  BadRequestException,
  HttpStatus,
  NotFoundException,
  UnauthorizedException,
  type ArgumentsHost,
} from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import { vi } from 'vitest';
import {
  ConflictDomainError,
  DomainValidationError,
  EntityNotFoundError,
  RateLimitExceededError,
} from '../errors/domain.error.js';
import { GlobalExceptionFilter } from './global-exception.filter.js';

describe('GlobalExceptionFilter', () => {
  function createHost(url = '/test-path') {
    const request = { url };
    const response = {};
    const reply = vi.fn();
    const getRequestUrl = vi.fn().mockReturnValue(url);
    const httpAdapterHost = {
      httpAdapter: {
        reply,
        getRequestUrl,
      },
    } as unknown as HttpAdapterHost;

    const host = {
      getType: () => 'http',
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;

    return { filter: new GlobalExceptionFilter(httpAdapterHost), reply, host, response };
  }

  it('formats standard HttpException instances consistently', () => {
    const { filter, reply, host, response } = createHost('/v1/items/1');

    filter.catch(new NotFoundException('Item not found'), host);

    expect(reply).toHaveBeenCalledWith(
      response,
      expect.objectContaining({
        statusCode: HttpStatus.NOT_FOUND,
        code: 'NOT_FOUND',
        message: 'Item not found',
        path: '/v1/items/1',
        timestamp: expect.any(String),
      }),
      HttpStatus.NOT_FOUND,
    );
  });

  it('normalizes Nest errorCode from authentication exceptions', () => {
    const { filter, reply, host, response } = createHost('/protected');

    filter.catch(
      new UnauthorizedException('Unauthorized', {
        errorCode: 'missing_credentials',
      } as unknown as string),
      host,
    );

    expect(reply).toHaveBeenCalledWith(
      response,
      expect.objectContaining({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: 'MISSING_CREDENTIALS',
        message: 'Unauthorized',
        path: '/protected',
      }),
      HttpStatus.UNAUTHORIZED,
    );
  });

  it('formats validation errors consistently', () => {
    const { filter, reply, host, response } = createHost('/validate');

    filter.catch(
      new BadRequestException({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        errors: [{ field: 'email', message: 'email must be an email' }],
      }),
      host,
    );

    expect(reply).toHaveBeenCalledWith(
      response,
      expect.objectContaining({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        errors: [{ field: 'email', message: 'email must be an email' }],
        path: '/validate',
      }),
      400,
    );
  });

  it('maps framework-free DomainError instances to HTTP responses', () => {
    const notFound = createHost('/v1/payments/ref-1');
    notFound.filter.catch(
      new EntityNotFoundError('Payment not found', 'PAYMENT_NOT_FOUND'),
      notFound.host,
    );
    expect(notFound.reply).toHaveBeenCalledWith(
      notFound.response,
      expect.objectContaining({
        statusCode: HttpStatus.NOT_FOUND,
        code: 'PAYMENT_NOT_FOUND',
        message: 'Payment not found',
        path: '/v1/payments/ref-1',
      }),
      HttpStatus.NOT_FOUND,
    );

    const conflict = createHost('/v1/payments');
    conflict.filter.catch(
      new ConflictDomainError('Duplicate idempotency key', 'IDEMPOTENCY_CONFLICT', {
        key: 'abc',
      }),
      conflict.host,
    );
    expect(conflict.reply).toHaveBeenCalledWith(
      conflict.response,
      expect.objectContaining({
        statusCode: HttpStatus.CONFLICT,
        code: 'IDEMPOTENCY_CONFLICT',
        message: 'Duplicate idempotency key',
        details: { key: 'abc' },
      }),
      HttpStatus.CONFLICT,
    );

    const rejected = createHost('/v1/payments');
    rejected.filter.catch(
      new DomainValidationError('Daily limit exceeded', 'DAILY_LIMIT'),
      rejected.host,
    );
    expect(rejected.reply).toHaveBeenCalledWith(
      rejected.response,
      expect.objectContaining({
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'DAILY_LIMIT',
        message: 'Daily limit exceeded',
      }),
      HttpStatus.UNPROCESSABLE_ENTITY,
    );

    const limited = createHost('/v1/payments/inquiries');
    limited.filter.catch(
      new RateLimitExceededError(
        'Too many requests',
        'BILL_INQUIRY_RATE_LIMITED',
        { retryAfterSeconds: 30 },
      ),
      limited.host,
    );
    expect(limited.reply).toHaveBeenCalledWith(
      limited.response,
      expect.objectContaining({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: 'BILL_INQUIRY_RATE_LIMITED',
        message: 'Too many requests',
        details: { retryAfterSeconds: 30 },
      }),
      HttpStatus.TOO_MANY_REQUESTS,
    );
  });

  it('masks unexpected non-HTTP errors behind a generic 500 response', () => {
    const { filter, reply, host, response } = createHost('/boom');

    filter.catch(new Error('sensitive database error'), host);

    expect(reply).toHaveBeenCalledWith(
      response,
      expect.objectContaining({
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error',
        path: '/boom',
        timestamp: expect.any(String),
      }),
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
  });
});
