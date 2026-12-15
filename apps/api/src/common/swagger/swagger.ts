import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger';

export const SWAGGER_UI_PATH = 'docs';
export const SWAGGER_JSON_PATH = '/docs-json';

export function buildOpenApiConfig() {
  return new DocumentBuilder()
    .setTitle('PayLink API')
    .setDescription('PayLink digital wallet and bill-payment platform API.')
    .setVersion('1.0.0')
    .addBearerAuth({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
      description: 'JWT access token',
    })
    .addApiKey(
      {
        type: 'apiKey',
        in: 'header',
        name: 'x-topupnet-signature',
        description:
          'HMAC-SHA256 signature over the raw request body in sha256=<hex> format',
      },
      'BillerSecret',
    )
    .build();
}

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const document = SwaggerModule.createDocument(app, buildOpenApiConfig());

  document.paths[SWAGGER_JSON_PATH] = {
    get: {
      tags: ['Platform'],
      summary: 'Export OpenAPI specification as JSON',
      operationId: 'getOpenApiJson',
      responses: {
        '200': {
          description: 'OpenAPI specification JSON document',
        },
      },
    },
  };

  document.paths = Object.fromEntries(
    Object.entries(document.paths).sort(([a], [b]) => a.localeCompare(b)),
  );

  return document;
}

export function setupSwagger(app: INestApplication): void {
  SwaggerModule.setup(
    SWAGGER_UI_PATH,
    app,
    () => createOpenApiDocument(app),
    {
      jsonDocumentUrl: SWAGGER_JSON_PATH,
      swaggerOptions: {
        persistAuthorization: true,
      },
    },
  );
}
