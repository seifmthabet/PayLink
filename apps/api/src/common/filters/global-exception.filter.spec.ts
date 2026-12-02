import {
  BadRequestException,
  HttpStatus,
  NotFoundException,
  UnauthorizedException,
  type ArgumentsHost,
} from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import { vi } from 'vitest';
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
