import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import { notFound } from '../../../common/errors/record-errors.js';
import { DatabaseService } from '../../../database/database.service.js';
import { likeText, paged } from '../../../database/paged.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  dbContext,
  type AuthContext,
} from '../../auth/application/auth-context.js';
import { StoreAccessService } from '../../store/application/store-access.service.js';
import type { CreateMedicineDto } from '../api/dto/create-medicine.dto.js';
import type { ListMedicinesDto } from '../api/dto/list-medicines.dto.js';
import type { MedicineItemDto } from '../api/dto/medicine-item.dto.js';
import {
  DB_TYPE,
  dbSchedule,
  medicineRefused,
  medicineValues,
} from './medicine-values.js';

/** $1 is the loose sale switch of the owner, for items that follow it. */
const SELECT = `SELECT id,
  CASE item_type WHEN 'other' THEN 'product' WHEN 'consult' THEN 'consultation' ELSE item_type END AS type,
  coalesce(doctor_id::text, '') AS "doctorId", brand_name AS brand, coalesce(generic_name, '') AS generic,
  coalesce(strength, '') AS strength, coalesce(dosage_form, '') AS form,
  coalesce(pack_label, '') AS "packDescription", units_per_pack AS "unitsPerPack",
  coalesce(unit_name, '') AS "unitName", coalesce(manufacturer, '') AS manufacturer, hsn_code AS hsn,
  gst_rate::float8 AS "gstRate", CASE schedule WHEN 'NDPS' THEN 'NARC' ELSE schedule END AS schedule,
  default_mrp_paise / 100.0::float8 AS mrp, low_level_units AS "lowStockLevel",
  CASE low_mode WHEN 'pct' THEN low_value END AS "lowStockPct", target_units AS "targetStock",
  min_age AS "minAge", max_age AS "maxAge",
  coalesce((SELECT b.barcode FROM medicine_barcode b WHERE b.medicine_id = medicine.id ORDER BY b.created_at LIMIT 1), '') AS barcode,
  CASE loose_sale WHEN 'default' THEN $1::boolean ELSE loose_sale = 'yes' END AS "allowLooseSale",
  coalesce(remarks, '') AS remarks, is_active AS active
  FROM medicine`;

const COLUMNS = `item_type, brand_name, generic_name, strength, dosage_form, pack_label, units_per_pack,
  unit_name, manufacturer, doctor_id, hsn_code, gst_rate, schedule, min_age, max_age, default_mrp_paise,
  loose_sale, low_mode, low_value, target_units, remarks, is_active`;
const names = COLUMNS.split(',').map((c) => c.trim());

/** Changes of these are logged on their own (CAT-06). */
const WATCHED = [
  ['schedule', 'schedule', 'Schedule'],
  ['gstRate', 'gst', 'GST rate'],
  ['mrp', 'price', 'MRP'],
] as const;

@Injectable()
export class MedicinesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly stores: StoreAccessService,
    private readonly audit: AuditService,
  ) {}

  list(auth: AuthContext, query: ListMedicinesDto) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const search = query.search ?? '';
      return paged<MedicineItemDto>(
        client,
        // CAT-03: a small spelling mistake still finds the medicine.
        `${SELECT} WHERE ($2::boolean OR is_active)
           AND ($3::text IS NULL OR schedule = $3) AND ($4::text IS NULL OR item_type = $4)
           AND ($5 = '' OR brand_name ILIKE $6 OR generic_name ILIKE $6 OR manufacturer ILIKE $6
                OR brand_name % $5 OR generic_name % $5
                OR EXISTS (SELECT 1 FROM medicine_barcode b WHERE b.medicine_id = medicine.id AND b.barcode = $5))`,
        [
          await this.stores.looseSaleDefault(client),
          query.includeInactive ?? false,
          query.schedule ? dbSchedule(query.schedule) : null,
          query.type ? DB_TYPE[query.type] : null,
          search,
          `%${likeText(search)}%`,
        ],
        query,
        {
          brand: 'brand_name',
          generic: 'generic_name',
          schedule: 'schedule',
          mrp: 'default_mrp_paise',
        },
      );
    });
  }

  create(auth: AuthContext, dto: CreateMedicineDto) {
    const values = medicineValues(dto);
    return this.database.withContext(dbContext(auth), async (client) => {
      const { rows } = await client
        .query(
          `INSERT INTO medicine (${COLUMNS}, org_id)
           VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}, $${names.length + 1}) RETURNING id`,
          [...values, auth.orgId],
        )
        .catch(medicineRefused);
      const id = rows[0].id as string;
      await this.saveBarcode(client, auth, id, dto.barcode);
      const after = await this.read(client, id);
      await this.log(
        client,
        auth,
        'catalogue',
        `Added item ${after.brand}`,
        id,
        undefined,
        after,
      );
      return after;
    });
  }

  update(auth: AuthContext, id: string, dto: CreateMedicineDto) {
    const values = medicineValues(dto);
    return this.database.withContext(dbContext(auth), async (client) => {
      const before = await this.read(client, id);
      // Switching an item off or on is its own right.
      if (
        before.active !== dto.active &&
        !auth.rights.catalogue?.includes('deactivate')
      ) {
        throw new ApiException(
          403,
          'NO_PERMISSION',
          'You do not have permission to do this.',
          'active',
        );
      }
      await client
        .query(
          `UPDATE medicine SET ${names.map((name, i) => `${name} = $${i + 1}`).join(', ')}
           WHERE id = $${names.length + 1}`,
          [...values, id],
        )
        .catch(medicineRefused);
      if (dto.barcode !== before.barcode)
        await this.saveBarcode(client, auth, id, dto.barcode);
      const after = await this.read(client, id);
      await this.log(
        client,
        auth,
        'catalogue',
        `Changed item ${after.brand}`,
        id,
        before,
        after,
      );
      for (const [field, eventType, label] of WATCHED) {
        if (before[field] !== after[field]) {
          const action = `${label} of ${after.brand}: ${before[field]} to ${after[field]}`;
          await this.log(
            client,
            auth,
            eventType,
            action,
            id,
            { [field]: before[field] },
            { [field]: after[field] },
          );
        }
      }
      return after;
    });
  }

  /** CAT-07: an item is switched off, never deleted. */
  setActive(auth: AuthContext, id: string, active: boolean) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const before = await this.read(client, id);
      await client.query('UPDATE medicine SET is_active = $2 WHERE id = $1', [
        id,
        active,
      ]);
      const after = await this.read(client, id);
      const action = `${active ? 'Turned on' : 'Deactivated'} item ${after.brand}`;
      await this.log(client, auth, 'catalogue', action, id, before, after);
      return after;
    });
  }

  private async saveBarcode(
    client: ClientBase,
    auth: AuthContext,
    id: string,
    barcode: string,
  ) {
    await client.query('DELETE FROM medicine_barcode WHERE medicine_id = $1', [
      id,
    ]);
    if (!barcode) return;
    await client
      .query(
        'INSERT INTO medicine_barcode (org_id, barcode, medicine_id) VALUES ($1, $2, $3)',
        [auth.orgId, barcode, id],
      )
      .catch(medicineRefused);
  }

  private async read(client: ClientBase, id: string): Promise<MedicineItemDto> {
    const { rows } = await client.query(`${SELECT} WHERE id = $2`, [
      await this.stores.looseSaleDefault(client),
      id,
    ]);
    if (!rows[0]) throw notFound('This medicine');
    return rows[0] as MedicineItemDto;
  }

  private log(
    client: ClientBase,
    auth: AuthContext,
    eventType: 'catalogue' | 'schedule' | 'gst' | 'price',
    action: string,
    id: string,
    oldValue?: object,
    newValue?: object,
  ) {
    return this.audit.write(client, {
      orgId: auth.orgId,
      userId: auth.user.id,
      eventType,
      action,
      entityType: 'medicine',
      entityId: id,
      oldValue,
      newValue,
    });
  }
}
