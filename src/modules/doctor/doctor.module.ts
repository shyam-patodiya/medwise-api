import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { DoctorsController } from './api/doctors.controller.js';
import { DoctorsService } from './application/doctors.service.js';

// Doctor master and working times (SC-12).
@Module({
  imports: [AuditModule],
  controllers: [DoctorsController],
  providers: [DoctorsService],
  exports: [DoctorsService],
})
export class DoctorModule {}
