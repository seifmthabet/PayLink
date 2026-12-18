import { randomBytes } from 'node:crypto';
import {
  Body,
  Controller,
  Get,
  Post,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  CurrentUser,
  JwtSigner,
  Public,
  TokenService,
} from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiBearerAuth } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEmail,
  IsString,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import type { AuthenticatedUser } from '../src/common/auth/authenticated-user.js';
import { Roles } from '../src/common/auth/roles.decorator.js';
import { Role } from '../src/common/auth/roles.enum.js';
import { setupSwagger } from '../src/common/swagger/swagger.js';
import { validateEnv } from '../src/config/env.validation.js';
import { DATABASE_CONNECTION, DATABASE_POOL } from '../src/database/index.js';

class NestedMetaDto {
  @IsString()
  source!: string;
}

class TestPayloadDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(3)
  label!: string;

  @ValidateIf((_, value) => value !== undefined)
  @ValidateNested()
  @Type(() => NestedMetaDto)
  meta?: NestedMetaDto;
}

@Controller('test-foundation')
class TestFoundationController {
  @Public()
  @Post('validate')
  validatePayload(@Body() body: TestPayloadDto) {
    return body;
  }

  @Public()
  @Get('crash')
  crash(): never {
    throw new Error('secret internal failure');
  }

  @Get('undeclared-policy')
  undeclaredPolicy() {
    return { ok: true };
  }

  @ApiBearerAuth()
  @Can.Anyone()
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return user;
  }

  @Roles(Role.Customer)
  @Get('customer')
  customerOnly(@CurrentUser() user: AuthenticatedUser) {
    return { ok: true, role: user.role };
  }

  @Roles(Role.Agent)
  @Get('agent')
  agentOnly(@CurrentUser() user: AuthenticatedUser) {
    return { ok: true, role: user.role };
  }

  @Roles(Role.Support)
  @Get('support')
  supportOnly(@CurrentUser() user: AuthenticatedUser) {
    return { ok: true, role: user.role };
  }

  @Roles(Role.Admin)
  @Get('admin')
  adminOnly(@CurrentUser() user: AuthenticatedUser) {
    return { ok: true, role: user.role };
  }

  @Roles(Role.Customer, Role.Agent)
  @Get('customer-or-agent')
  customerOrAgent(@CurrentUser() user: AuthenticatedUser) {
    return { ok: true, role: user.role };
  }
}

describe('API Foundation (Auth, Roles, Validation, Error Filter, Swagger)', () => {
  let app: INestApplication<App>;
  let tokens: TokenService;
  const previousEnv = {
    DATABASE_URL: process.env.DATABASE_URL,
    JWT_SECRET: process.env.JWT_SECRET,
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = 'postgres://postgres:dev@localhost:5432/paylink';
    process.env.JWT_SECRET = randomBytes(32).toString('hex');

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [TestFoundationController],
    })
      .overrideProvider(DATABASE_POOL)
      .useValue({
        query: vi.fn().mockResolvedValue({ rows: [{ '?column?': 1 }] }),
        end: vi.fn(),
        ended: true,
        ending: false,
      })
      .overrideProvider(DATABASE_CONNECTION)
      .useValue({})
      .compile();

    app = moduleRef.createNestApplication();
    app.enableShutdownHooks();
    setupSwagger(app);
    await app.init();

    tokens = app.get(TokenService);
  });

  afterAll(async () => {
    await app?.close();

    if (previousEnv.DATABASE_URL === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = previousEnv.DATABASE_URL;
    }

    if (previousEnv.JWT_SECRET === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = previousEnv.JWT_SECRET;
    }
  });

  async function issueToken(id: string, role: Role): Promise<string> {
    const issued = await tokens.issue(id, { claims: { role } });
    return issued.accessToken;
  }

  it('keeps existing public endpoints accessible without authentication', async () => {
    const response = await request(app.getHttpServer())
      .get('/health')
      .expect(200);

    expect(response.body).toEqual({
      status: 'healthy',
      timestamp: expect.any(String),
      checks: {
        database: 'up',
        rabbitmq: 'up',
      },
    });
  });

  it('rejects unauthenticated requests with 401 and consistent error shape', async () => {
    const response = await request(app.getHttpServer())
      .get('/test-foundation/me')
      .expect(401);

    expect(response.headers['www-authenticate']).toContain('Bearer');
    expect(response.headers['x-request-id']).toBe(response.body.requestId);
    expect(response.body).toEqual({
      statusCode: 401,
      code: 'MISSING_CREDENTIALS',
      message: 'Unauthorized',
      timestamp: expect.any(String),
      requestId: expect.any(String),
      path: '/test-foundation/me',
    });
  });

  it('propagates a valid incoming X-Request-Id and generates one when it is missing or invalid', async () => {
    const echoed = await request(app.getHttpServer())
      .get('/health')
      .set('X-Request-Id', 'client-request-123')
      .expect(200);
    expect(echoed.headers['x-request-id']).toBe('client-request-123');

    const generated = await request(app.getHttpServer())
      .get('/health')
      .expect(200);
    expect(generated.headers['x-request-id']).toMatch(
      /^[0-9a-f-]{36}$/,
    );

    const badHeader = await request(app.getHttpServer())
      .get('/test-foundation/me')
      .set('X-Request-Id', 'bad id with spaces')
      .expect(401);
    expect(badHeader.headers['x-request-id']).toBe(badHeader.body.requestId);
    expect(badHeader.body.requestId).not.toBe('bad id with spaces');
  });

  it('rejects invalid JWT tokens and tokens without valid role claims with 401', async () => {
    const invalidRes = await request(app.getHttpServer())
      .get('/test-foundation/me')
      .set('Authorization', 'Bearer not-a-valid-jwt')
      .expect(401);

    expect(invalidRes.body).toEqual({
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: 'malformed token',
      timestamp: expect.any(String),
      requestId: expect.any(String),
      path: '/test-foundation/me',
    });

    const missingRoleIssued = await tokens.issue('user-no-role');
    const missingRoleRes = await request(app.getHttpServer())
      .get('/test-foundation/me')
      .set('Authorization', `Bearer ${missingRoleIssued.accessToken}`)
      .expect(401);

    expect(missingRoleRes.body.statusCode).toBe(401);
    expect(missingRoleRes.body.code).toBe('UNAUTHORIZED');

    const wrongSecretSigner = new JwtSigner({
      key: randomBytes(32).toString('hex'),
      ttl: '15m',
    });
    const wrongSecretToken = wrongSecretSigner.sign({
      sub: 'user-1',
      role: Role.Admin,
    });
    const wrongSecretRes = await request(app.getHttpServer())
      .get('/test-foundation/me')
      .set('Authorization', `Bearer ${wrongSecretToken}`)
      .expect(401);

    expect(wrongSecretRes.body).toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: 'invalid signature',
      path: '/test-foundation/me',
    });

    const expiredSigner = new JwtSigner({
      key: process.env.JWT_SECRET!,
      ttl: '15m',
      now: () => Date.now() - 3_600_000,
    });
    const expiredToken = expiredSigner.sign({
      sub: 'user-1',
      role: Role.Customer,
    });
    const expiredRes = await request(app.getHttpServer())
      .get('/test-foundation/me')
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(401);

    expect(expiredRes.body).toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: 'token expired',
      path: '/test-foundation/me',
    });

    const validCustomerToken = await issueToken('cust-1', Role.Customer);
    const [headerB64, , sigB64] = validCustomerToken.split('.');
    const escalatedPayload = Buffer.from(
      JSON.stringify({
        sub: 'cust-1',
        role: Role.Admin,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 900,
      }),
    ).toString('base64url');
    const tamperedToken = `${headerB64}.${escalatedPayload}.${sigB64}`;

    await request(app.getHttpServer())
      .get('/test-foundation/me')
      .set('Authorization', `Bearer ${tamperedToken}`)
      .expect(401);

    const algNoneHeader = Buffer.from(
      JSON.stringify({ alg: 'none', typ: 'JWT' }),
    ).toString('base64url');
    const algNoneToken = `${algNoneHeader}.${escalatedPayload}.`;

    await request(app.getHttpServer())
      .get('/test-foundation/me')
      .set('Authorization', `Bearer ${algNoneToken}`)
      .expect(401);
  });

  it('authenticates valid JWTs and enforces @Roles for Customer, Agent, Support, and Admin', async () => {
    const customerToken = await issueToken('cust-1', Role.Customer);
    const agentToken = await issueToken('agent-1', Role.Agent);
    const supportToken = await issueToken('supp-1', Role.Support);
    const adminToken = await issueToken('admin-1', Role.Admin);

    const meRes = await request(app.getHttpServer())
      .get('/test-foundation/me')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);

    expect(meRes.body).toEqual({ id: 'cust-1', role: Role.Customer });

    await request(app.getHttpServer())
      .get('/test-foundation/customer')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200)
      .expect({ ok: true, role: Role.Customer });

    await request(app.getHttpServer())
      .get('/test-foundation/agent')
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(200)
      .expect({ ok: true, role: Role.Agent });

    await request(app.getHttpServer())
      .get('/test-foundation/support')
      .set('Authorization', `Bearer ${supportToken}`)
      .expect(200)
      .expect({ ok: true, role: Role.Support });

    await request(app.getHttpServer())
      .get('/test-foundation/admin')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
      .expect({ ok: true, role: Role.Admin });

    await request(app.getHttpServer())
      .get('/test-foundation/customer-or-agent')
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(200);

    const forbiddenRes = await request(app.getHttpServer())
      .get('/test-foundation/admin')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);

    expect(forbiddenRes.body).toEqual({
      statusCode: 403,
      code: 'FORBIDDEN',
      message: 'Forbidden',
      timestamp: expect.any(String),
      requestId: expect.any(String),
      path: '/test-foundation/admin',
    });

    const undeclaredRes = await request(app.getHttpServer())
      .get('/test-foundation/undeclared-policy')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);

    expect(undeclaredRes.body.code).toBe('FORBIDDEN');
  });

  it('validates DTOs globally with whitelist stripping and consistent 422 validation error bodies', async () => {
    const validRes = await request(app.getHttpServer())
      .post('/test-foundation/validate')
      .send({
        email: 'user@paylink.example',
        label: 'valid-label',
        role: 'admin',
        extraProperty: 'should-be-stripped',
        meta: {
          source: 'mobile',
          injected: 'strip-me',
        },
      })
      .expect(201);

    expect(validRes.body).toEqual({
      email: 'user@paylink.example',
      label: 'valid-label',
      meta: {
        source: 'mobile',
      },
    });

    const invalidRes = await request(app.getHttpServer())
      .post('/test-foundation/validate')
      .send({
        email: 'not-an-email',
        label: 'x',
      })
      .expect(422);

    expect(invalidRes.body).toEqual({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      errors: expect.arrayContaining([
        expect.objectContaining({ field: 'email' }),
        expect.objectContaining({ field: 'label' }),
      ]),
      timestamp: expect.any(String),
      requestId: expect.any(String),
      path: '/test-foundation/validate',
    });

    const malformedJsonRes = await request(app.getHttpServer())
      .post('/test-foundation/validate')
      .set('Content-Type', 'application/json')
      .send('{"email":')
      .expect(400);

    expect(malformedJsonRes.body).toEqual({
      statusCode: 400,
      code: 'BAD_REQUEST',
      message: expect.any(String),
      timestamp: expect.any(String),
      requestId: expect.any(String),
      path: '/test-foundation/validate',
    });
  });

  it('returns consistent 404 and 500 error responses without leaking internals', async () => {
    const notFoundRes = await request(app.getHttpServer())
      .get('/does-not-exist')
      .expect(404);

    expect(notFoundRes.body).toEqual({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: expect.any(String),
      timestamp: expect.any(String),
      requestId: expect.any(String),
      path: '/does-not-exist',
    });

    const crashRes = await request(app.getHttpServer())
      .get('/test-foundation/crash')
      .expect(500);

    expect(crashRes.body).toEqual({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      timestamp: expect.any(String),
      requestId: expect.any(String),
      path: '/test-foundation/crash',
    });
  });

  it('serves Swagger UI at /docs and exports OpenAPI JSON at /docs-json', async () => {
    const uiRes = await request(app.getHttpServer()).get('/docs').expect(200);
    expect(uiRes.text).toContain('swagger-ui');

    const jsonRes = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);

    expect(jsonRes.body).toMatchObject({
      openapi: expect.any(String),
      info: {
        title: 'PayLink API',
        version: '1.0.0',
      },
      components: {
        securitySchemes: {
          bearer: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
          },
        },
      },
    });
    expect(jsonRes.body.paths['/health']).toBeDefined();
    expect(jsonRes.body.paths['/docs-json']).toBeDefined();
    expect(jsonRes.body.paths['/test-foundation/me'].get.security).toEqual([
      { bearer: [] },
    ]);
  });

  it('fails startup validation when JWT_SECRET is missing or shorter than 32 bytes', () => {
    const databaseUrl = 'postgres://postgres:dev@localhost:5432/paylink';

    expect(() => validateEnv({ DATABASE_URL: databaseUrl })).toThrow(
      'Missing required environment variable "JWT_SECRET"',
    );

    expect(() =>
      validateEnv({ DATABASE_URL: databaseUrl, JWT_SECRET: 'short-secret' }),
    ).toThrow('HS256 requires a secret of at least 32 bytes');
  });
});
