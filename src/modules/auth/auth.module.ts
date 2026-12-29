import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import type { Env } from '../../config/env.validation.js';
import { AuditModule } from '../audit/audit.module.js';
import { RoleModule } from '../role/role.module.js';
import { StoreModule } from '../store/store.module.js';
import { UserModule } from '../user/user.module.js';
import { AuthController } from './api/auth.controller.js';
import { AuthGuard } from './api/auth.guard.js';
import { OtpSender } from './application/otp-sender.js';
import { SessionService } from './application/session.service.js';
import { SignInService } from './application/sign-in.service.js';

// Sign-in codes, sessions, store choice and PIN switch (SC-01 to SC-03).
@Module({
  imports: [
    AuditModule,
    RoleModule,
    StoreModule,
    UserModule,
    // Per IP address, on top of the limits for each mobile number.
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => [
        {
          ttl: 60_000,
          limit: config.get('AUTH_RATE_LIMIT_PER_MINUTE', { infer: true }),
        },
      ],
    }),
  ],
  controllers: [AuthController],
  providers: [
    SessionService,
    SignInService,
    OtpSender,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AuthModule {}
