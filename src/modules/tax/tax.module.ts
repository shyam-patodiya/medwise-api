import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { StoreModule } from '../store/store.module.js';
import { TaxChecksController } from './api/tax-checks.controller.js';
import { TaxController } from './api/tax.controller.js';
import { TaxChecksService } from './application/tax-checks.service.js';
import { TaxNamesService } from './application/tax-names.service.js';
import { TaxRecordsService } from './application/tax-records.service.js';
import { TaxService } from './application/tax.service.js';

// Legal entity, GST registrations and store tax status (ORG-06).
@Module({
  imports: [AuditModule, StoreModule],
  controllers: [TaxController, TaxChecksController],
  providers: [TaxService, TaxChecksService, TaxNamesService, TaxRecordsService],
  exports: [TaxRecordsService],
})
export class TaxModule {}
