import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { SessionRevokeModule } from '../session-revoke/session-revoke.module.js';
import { RoleModule } from '../role/role.module.js';
import { StoreModule } from '../store/store.module.js';
import { UsersController } from './api/users.controller.js';
import { UserSignInService } from './application/user-sign-in.service.js';
import { UsersService } from './application/users.service.js';

// Users of an owner and their stores (SC-06).
@Module({
  imports: [AuditModule, RoleModule, StoreModule, SessionRevokeModule],
  controllers: [UsersController],
  providers: [UsersService, UserSignInService],
  exports: [UserSignInService],
})
export class UserModule {}
