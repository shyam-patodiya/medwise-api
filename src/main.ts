import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import type { Env } from './config/env.validation.js';

const app = await NestFactory.create(AppModule);
configureApp(app);
// A stop signal runs the shutdown hooks, so the database pool is closed.
app.enableShutdownHooks();

const port = app
  .get<ConfigService<Env, true>>(ConfigService)
  .get('PORT', { infer: true });
await app.listen(port);
Logger.log(`API ready at http://localhost:${port}/api/v1`, 'Bootstrap');
