import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import { notFound, stale } from '../../../common/errors/record-errors.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  dbContext,
  type AuthContext,
} from '../../auth/application/auth-context.js';
import type { CreateStoreDto } from '../api/dto/create-store.dto.js';
import type { UpdateAccountSettingsDto } from '../api/dto/update-account-settings.dto.js';
import type { UpdateStoreSettingsDto } from '../api/dto/update-store-settings.dto.js';
import type { UpdateStoreDto } from '../api/dto/update-store.dto.js';

/** API name to column. Only these can ever be written. */
const PROFILE = {
  name: 'name',
  companyName: 'company_name',
  address: 'address',
  city: 'city',
  district: 'district',
  stateCode: 'state_code',
  gstin: 'gstin',
  phone: 'phone',
  drugLicenceNo: 'drug_licence_no',
  openedOn: 'opened_on',
  otherLicenceNos: 'other_licence_nos',
  logo: 'logo_url',
};
const SETTINGS = {
  expiryWarningDays: 'expiry_warning_days',
  sessionTimeoutMin: 'session_timeout_min',
  pinLength: 'pin_length',
  h1RetentionYears: 'h1_retention_years',
  discountLimitPct: 'discount_limit_pct',
  negativeStockAllowed: 'negative_stock_allowed',
  printFormat: 'print_format',
  thermalWidthMm: 'thermal_width_mm',
};

const select = (columns: Record<string, string>) =>
  Object.entries(columns)
    .map(([key, column]) => `${column} AS "${key}"`)
    .join(', ');

const PROFILE_SELECT = `SELECT id, code, bill_prefix AS "billPrefix", status,
  store_type AS "storeType", ${select(PROFILE)}, row_version AS "rowVersion"
  FROM store WHERE id = $1`;
const SETTINGS_SELECT = `SELECT ${select(SETTINGS)}, row_version AS "rowVersion"
  FROM store_setting WHERE store_id = $1`;

/** Profile and settings of the store of the session, and the owner's words. */
@Injectable()
export class StoresService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  profile(auth: AuthContext) {
    return this.database.withContext(dbContext(auth), (client) =>
      this.read(client, PROFILE_SELECT, auth.storeId!),
    );
  }

  settings(auth: AuthContext) {
    return this.database.withContext(dbContext(auth), async (client) =>
      withNumber(await this.read(client, SETTINGS_SELECT, auth.storeId!)),
    );
  }

  /** A new store, up to the limit of the owner's plan. */
  create(auth: AuthContext, dto: CreateStoreDto) {
    const id = randomUUID();
    const context = dbContext(auth);
    context.storeIds.push(id);
    return this.database.withContext(context, async (client) => {
      // Locked, so two requests cannot pass the limit together.
      const account = await client.query(
        'SELECT store_limit AS "limit" FROM organisation FOR UPDATE',
      );
      const limit = account.rows[0].limit as number | null;
      const existing = await client.query(
        'SELECT bill_prefix AS prefix FROM store',
      );
      if (limit !== null && existing.rows.length >= limit) {
        throw new ApiException(
          422,
          'STORE_LIMIT',
          `Your plan allows ${limit} store(s). Ask Logicwise to move your account to a higher plan.`,
        );
      }
      const used = existing.rows.map((row) => row.prefix as string);
      await client.query(
        `INSERT INTO store (id, org_id, name, company_name, store_type, code, bill_prefix, address, city, state_code)
         VALUES ($1, $2, $3, $4, $5::text, next_store_code($8::text, $7::text, $5::text), $9, $6, $7::text, $8::text)`,
        [
          id,
          auth.orgId,
          dto.name,
          dto.companyName,
          dto.storeType,
          dto.address,
          dto.city,
          dto.stateCode,
          billPrefix(dto.city, used),
        ],
      );
      await client.query(
        'INSERT INTO store_setting (store_id, org_id) VALUES ($1, $2)',
        [id, auth.orgId],
      );
      const store = await this.read(client, PROFILE_SELECT, id);
      await this.audit.write(client, {
        orgId: auth.orgId,
        storeId: id,
        userId: auth.user.id,
        eventType: 'store',
        action: `Created store ${dto.name}`,
        entityType: 'store',
        entityId: id,
        newValue: withoutPicture(store),
      });
      return store;
    });
  }

  /** Switches that apply to the whole account. */
  accountSettings(auth: AuthContext) {
    return this.database.withContext(dbContext(auth), (client) =>
      this.readAccount(client),
    );
  }

  updateAccountSettings(auth: AuthContext, dto: UpdateAccountSettingsDto) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const before = await this.readAccount(client);
      await client.query(
        `UPDATE organisation SET returns_enabled = coalesce($1, returns_enabled),
           loose_sale_default = coalesce($2, loose_sale_default)`,
        [dto.returnsEnabled ?? null, dto.looseSaleDefault ?? null],
      );
      const after = await this.readAccount(client);
      await this.audit.write(client, {
        orgId: auth.orgId,
        userId: auth.user.id,
        eventType: 'settings',
        action: 'Changed account settings',
        oldValue: before,
        newValue: after,
      });
      return after;
    });
  }

  private async readAccount(client: ClientBase) {
    const { rows } = await client.query(
      `SELECT returns_enabled AS "returnsEnabled", loose_sale_default AS "looseSaleDefault"
       FROM organisation`,
    );
    return rows[0] as { returnsEnabled: boolean; looseSaleDefault: boolean };
  }

  updateProfile(auth: AuthContext, dto: UpdateStoreDto) {
    return this.update(auth, dto, {
      table: 'store',
      key: 'id',
      columns: PROFILE,
      select: PROFILE_SELECT,
      eventType: 'store',
      action: 'Changed the store profile',
    });
  }

  updateSettings(auth: AuthContext, dto: UpdateStoreSettingsDto) {
    return this.update(auth, dto, {
      table: 'store_setting',
      key: 'store_id',
      columns: SETTINGS,
      select: SETTINGS_SELECT,
      eventType: 'settings',
      action: 'Changed the store settings',
    }).then(withNumber);
  }

  updateLabels(auth: AuthContext, changes: Record<string, unknown>) {
    const entries = Object.entries(changes);
    const valid = entries.every(
      ([key, value]) =>
        /^[A-Za-z0-9_.-]{1,60}$/.test(key) &&
        typeof value === 'string' &&
        value.length <= 40,
    );
    if (!valid || entries.length > 200) {
      throw new ApiException(
        400,
        'VALIDATION',
        'Each word must be text of up to 40 characters.',
        'labels',
      );
    }
    return this.database.withContext(dbContext(auth), async (client) => {
      const { rows } = await client.query(
        'SELECT labels FROM organisation FOR UPDATE',
      );
      const before = rows[0].labels as Record<string, string>;
      const labels = { ...before };
      for (const [key, value] of entries as [string, string][]) {
        if (value.trim()) labels[key] = value.trim();
        else delete labels[key];
      }
      await client.query('UPDATE organisation SET labels = $1', [
        JSON.stringify(labels),
      ]);
      await this.audit.write(client, {
        orgId: auth.orgId,
        userId: auth.user.id,
        eventType: 'settings',
        action: 'Changed menu and bill words',
        oldValue: before,
        newValue: labels,
      });
      return { labels };
    });
  }

  private async read(client: ClientBase, sql: string, storeId: string) {
    const { rows } = await client.query(sql, [storeId]);
    if (!rows[0]) throw notFound('The store');
    return rows[0] as Record<string, unknown>;
  }

  private update(
    auth: AuthContext,
    dto: object,
    target: {
      table: 'store' | 'store_setting';
      key: 'id' | 'store_id';
      columns: Record<string, string>;
      select: string;
      eventType: 'store' | 'settings';
      action: string;
    },
  ) {
    const { rowVersion, ...fields } = dto as Record<string, unknown>;
    const changes = Object.entries(target.columns).filter(
      ([key]) => fields[key] !== undefined,
    );
    return this.database.withContext(dbContext(auth), async (client) => {
      const before = await this.read(client, target.select, auth.storeId!);
      if (before.rowVersion !== rowVersion) throw stale();
      if (changes.length === 0) return before;
      const assignments = changes.map(
        ([, column], i) => `${column} = $${i + 3}`,
      );
      const { rowCount } = await client.query(
        `UPDATE ${target.table} SET ${assignments.join(', ')}
         WHERE ${target.key} = $1 AND row_version = $2`,
        [auth.storeId, rowVersion, ...changes.map(([key]) => fields[key])],
      );
      if (rowCount !== 1) throw stale();
      const after = await this.read(client, target.select, auth.storeId!);
      await this.audit.write(client, {
        orgId: auth.orgId,
        storeId: auth.storeId,
        userId: auth.user.id,
        eventType: target.eventType,
        action: target.action,
        entityType: target.table,
        entityId: auth.storeId!,
        oldValue: withoutPicture(before),
        newValue: withoutPicture(after),
      });
      return after;
    });
  }
}

/** Bill prefix from the city, unique for the owner: PUN, then PU2, PU3. */
export function billPrefix(city: string, used: string[]): string {
  const letters = city.replace(/[^A-Za-z]/g, '').toUpperCase();
  let prefix = letters.slice(0, 3);
  for (let n = 2; used.includes(prefix); n++) {
    prefix = letters.slice(0, 2) + n;
  }
  return prefix;
}

/** A logo is large, so the audit log records only that there is one. */
const withoutPicture = (row: Record<string, unknown>) =>
  row.logo ? { ...row, logo: 'picture' } : row;

/** PostgreSQL returns numeric as text. */
const withNumber = (row: Record<string, unknown>) => ({
  ...row,
  discountLimitPct: Number(row.discountLimitPct),
});
