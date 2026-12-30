import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  type OpenAPIObject,
  SwaggerModule,
} from '@nestjs/swagger';
import { ERROR_CODES } from './common/errors/error-codes.js';

const ERROR = '#/components/schemas/ApiError';

/** API documents: UI at /api/docs, JSON at /api/docs-json. */
export function setupSwagger(app: INestApplication): void {
  const codes = Object.entries(ERROR_CODES)
    .map(([status, list]) => `- ${status}: ${list.join(', ')}`)
    .join('\n');
  const config = new DocumentBuilder()
    .setTitle('Medwise API')
    .setDescription(
      `Every refused call replies with the ApiError shape. Its codes, by status:\n\n${codes}`,
    )
    .setVersion('1')
    .addBearerAuth()
    .build();
  SwaggerModule.setup(
    'api/docs',
    app,
    describeErrors(SwaggerModule.createDocument(app, config)),
  );
}

/** Gives every error reply the one shape the filter sends. */
function describeErrors(document: OpenAPIObject): OpenAPIObject {
  document.components ??= {};
  document.components.schemas ??= {};
  document.components.schemas.ApiError = {
    type: 'object',
    required: ['code', 'field', 'message'],
    properties: {
      code: {
        type: 'string',
        enum: [...new Set(Object.values(ERROR_CODES).flat())].sort(),
      },
      field: {
        type: 'string',
        nullable: true,
        description: 'The input the message belongs beside',
      },
      message: { type: 'string' },
      retryAfterSec: {
        type: 'number',
        description: 'On a limit that ends by itself',
      },
    },
  };
  for (const path of Object.values(document.paths)) {
    for (const operation of Object.values(path) as {
      responses?: Record<string, object>;
    }[]) {
      for (const [status, response] of Object.entries(
        operation.responses ?? {},
      )) {
        if (Number(status) >= 400) {
          Object.assign(response, {
            content: { 'application/json': { schema: { $ref: ERROR } } },
          });
        }
      }
    }
  }
  return document;
}
