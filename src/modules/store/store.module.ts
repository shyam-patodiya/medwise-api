import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { StoresController } from './api/stores.controller.js';
import { StoreAccessService } from './application/store-access.service.js';
import { StoresService } from './application/stores.service.js';

// Store profile, settings and labels (SC-05).
@Module({
  imports: [AuditModule],
  controllers: [StoresController],
  providers: [StoreAccessService, StoresService],
  exports: [StoreAccessService],
})
export class StoreModule {}
