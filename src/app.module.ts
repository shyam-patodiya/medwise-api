import { TaxModule } from './modules/tax/tax.module.js';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { validateEnv } from './config/env.validation.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { PlatformModule } from './modules/platform/platform.module.js';
import { StoreModule } from './modules/store/store.module.js';
import { UserModule } from './modules/user/user.module.js';
import { RoleModule } from './modules/role/role.module.js';
import { MedicineModule } from './modules/medicine/medicine.module.js';
import { SupplierModule } from './modules/supplier/supplier.module.js';
import { DoctorModule } from './modules/doctor/doctor.module.js';
import { CustomerModule } from './modules/customer/customer.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { PurchaseModule } from './modules/purchase/purchase.module.js';
import { PurchaseOrderModule } from './modules/purchase-order/purchase-order.module.js';
import { BillingModule } from './modules/billing/billing.module.js';
import { CreditNoteModule } from './modules/credit-note/credit-note.module.js';
import { AppointmentModule } from './modules/appointment/appointment.module.js';
import { PatientPortalModule } from './modules/patient-portal/patient-portal.module.js';
import { ComplianceModule } from './modules/compliance/compliance.module.js';
import { ReportModule } from './modules/report/report.module.js';
import { AuditModule } from './modules/audit/audit.module.js';

@Module({
  imports: [
    // validateEnv stops the start when a setting is missing or wrong.
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    DatabaseModule,
    AuthModule,
    PlatformModule,
    StoreModule,
    TaxModule,
    UserModule,
    RoleModule,
    MedicineModule,
    SupplierModule,
    DoctorModule,
    CustomerModule,
    InventoryModule,
    PurchaseModule,
    PurchaseOrderModule,
    BillingModule,
    CreditNoteModule,
    AppointmentModule,
    PatientPortalModule,
    ComplianceModule,
    ReportModule,
    AuditModule,
    HealthModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
