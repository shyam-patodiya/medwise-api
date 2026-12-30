import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { StoreModule } from '../store/store.module.js';
import { MedicinesController } from './api/medicines.controller.js';
import { MedicinesService } from './application/medicines.service.js';

// Medicines, barcodes and catalogue import (SC-09, SC-10).
@Module({
  imports: [AuditModule, StoreModule],
  controllers: [MedicinesController],
  providers: [MedicinesService],
  exports: [MedicinesService],
})
export class MedicineModule {}
