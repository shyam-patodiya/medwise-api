import { Module } from '@nestjs/common';
import { AuditService } from './application/audit.service.js';
import { RefusalService } from './application/refusal.service.js';

// Audit log writer and viewer (SC-33).
@Module({
  providers: [AuditService, RefusalService],
  exports: [AuditService, RefusalService],
})
export class AuditModule {}
