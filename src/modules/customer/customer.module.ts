import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { UserLookupModule } from '../user-lookup/user-lookup.module.js';
import { PatientsController } from './api/patients.controller.js';
import { PatientsService } from './application/patients.service.js';

// Patients and buyers (SC-13).
@Module({
  imports: [AuditModule, UserLookupModule],
  controllers: [PatientsController],
  providers: [PatientsService],
  exports: [PatientsService],
})
export class CustomerModule {}
