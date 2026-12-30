import {
  ValidationPipe,
  VersioningType,
  type INestApplication,
} from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import { ApiExceptionFilter } from './common/errors/api-exception.filter.js';
import { toValidationException } from './common/errors/validation-errors.js';
import type { Env } from './config/env.validation.js';
import { setupSwagger } from './swagger.js';

/** Configures the application. main.ts and the end-to-end tests both call it. */
export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  // Normal setting. To go back, uncomment this line and delete the app.use below.
  app.use(helmet());
  // LAN testing: lets Swagger load over plain HTTP from another PC.
  // app.use(
  //   helmet({
  //     contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
  //   }),
  // );
  // Room for a store logo of 200 KB sent inside the JSON.
  (app as NestExpressApplication).useBodyParser('json', { limit: '400kb' });
  app.enableCors({
    origin: config.get('CORS_ORIGINS', { infer: true }),
  });
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      exceptionFactory: toValidationException,
    }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  if (config.get('SWAGGER_ENABLED', { infer: true })) setupSwagger(app);
}
