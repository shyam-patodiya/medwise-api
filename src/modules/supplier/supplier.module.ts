import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { SuppliersController } from './api/suppliers.controller.js';
import { SuppliersService } from './application/suppliers.service.js';

// Supplier master (SC-11).
@Module({
  imports: [AuditModule],
  controllers: [SuppliersController],
  providers: [SuppliersService],
  exports: [SuppliersService],
})
export class SupplierModule {}
