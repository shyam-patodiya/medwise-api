import { Module } from '@nestjs/common';
import { UserLookupModule } from '../user-lookup/user-lookup.module.js';
import { AuditLogController } from './api/audit-log.controller.js';
import { AuditLogService } from './application/audit-log.service.js';
import { AuditService } from './application/audit.service.js';
import { RefusalService } from './application/refusal.service.js';

// Audit log writer and viewer (SC-33).
@Module({
  imports: [UserLookupModule],
  controllers: [AuditLogController],
  providers: [AuditLogService, AuditService, RefusalService],
  exports: [AuditService, RefusalService],
})
export class AuditModule {}
