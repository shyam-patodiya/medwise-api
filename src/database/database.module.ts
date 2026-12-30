import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import type { Env } from '../config/env.validation.js';
import {
  AUTH_POOL,
  DatabaseService,
  PG_POOL,
  PLATFORM_POOL,
} from './database.service.js';
import { pgTypes } from './pg-types.js';

function pool(
  token: symbol,
  url: 'DATABASE_URL' | 'AUTH_DATABASE_URL' | 'PLATFORM_DATABASE_URL',
) {
  return {
    provide: token,
    inject: [ConfigService],
    useFactory: (config: ConfigService<Env, true>) =>
      config.get(url, { infer: true })
        ? new Pool({
            connectionString: config.get(url, { infer: true }),
            max: config.get('DATABASE_POOL_MAX', { infer: true }),
            connectionTimeoutMillis: 5000,
            types: pgTypes,
          })
        : null,
  };
}

@Global()
@Module({
  providers: [
    pool(PG_POOL, 'DATABASE_URL'),
    pool(AUTH_POOL, 'AUTH_DATABASE_URL'),
    pool(PLATFORM_POOL, 'PLATFORM_DATABASE_URL'),
    DatabaseService,
  ],
  exports: [DatabaseService],
})
export class DatabaseModule {}
