import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { UserLookupModule } from '../user-lookup/user-lookup.module.js';
import { RolesController } from './api/roles.controller.js';
import { AccessService } from './application/access.service.js';
import { RolesService } from './application/roles.service.js';

// Roles and the permission matrix (SC-07, SC-08).
@Module({
  imports: [AuditModule, UserLookupModule],
  controllers: [RolesController],
  providers: [AccessService, RolesService],
  exports: [AccessService, RolesService],
})
export class RoleModule {}
