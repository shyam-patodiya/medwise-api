import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';
import type { ListQueryDto } from '../../../common/dto/list-query.dto.js';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import { duplicateAs, notFound } from '../../../common/errors/record-errors.js';
import { DatabaseService } from '../../../database/database.service.js';
import { likeText, paged } from '../../../database/paged.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  dbContext,
  type AuthContext,
} from '../../auth/application/auth-context.js';
import type { CreateSupplierDto } from '../api/dto/create-supplier.dto.js';
import type { SupplierItemDto } from '../api/dto/supplier-item.dto.js';

const SELECT = `SELECT id, name, coalesce(gstin, '') AS gstin, coalesce(contact_name, '') AS contact,
  coalesce(contact_phone, '') AS phone, coalesce(address, '') AS address, coalesce(city, '') AS city,
  coalesce(payment_terms, '') AS "paymentTerms", is_active AS active
  FROM supplier`;

const gstinTaken = duplicateAs(
  'gstin',
  'Another supplier already has this GSTIN.',
);

const values = (dto: CreateSupplierDto) => [
  dto.name,
  dto.gstin ?? null,
  dto.contact ?? null,
  dto.phone ?? null,
  dto.address ?? null,
  dto.city ?? null,
  dto.paymentTerms ?? null,
  dto.active,
];

@Injectable()
export class SuppliersService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  list(auth: AuthContext, query: ListQueryDto) {
    return this.database.withContext(dbContext(auth), (client) =>
      paged<SupplierItemDto>(
        client,
        `${SELECT} WHERE ($1::boolean OR is_active)
           AND (name ILIKE $2 OR gstin ILIKE $2 OR city ILIKE $2)`,
        [query.includeInactive ?? false, `%${likeText(query.search ?? '')}%`],
        query,
        { name: 'name', city: 'city', terms: 'payment_terms' },
      ),
    );
  }

  create(auth: AuthContext, dto: CreateSupplierDto) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const { rows } = await client
        .query(
          `INSERT INTO supplier (name, gstin, contact_name, contact_phone, address, city, payment_terms, is_active, org_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
          [...values(dto), auth.orgId],
        )
        .catch(gstinTaken);
      const after = await this.read(client, rows[0].id as string);
      await this.log(
        client,
        auth,
        `Added supplier ${after.name}`,
        after.id,
        undefined,
        after,
      );
      return after;
    });
  }

  update(auth: AuthContext, id: string, dto: CreateSupplierDto) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const before = await this.read(client, id);
      // Switching a supplier off or on is its own right.
      if (
        before.active !== dto.active &&
        !auth.rights.purchase?.includes('deactivate')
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
          `UPDATE supplier SET name = $1, gstin = $2, contact_name = $3, contact_phone = $4,
             address = $5, city = $6, payment_terms = $7, is_active = $8 WHERE id = $9`,
          [...values(dto), id],
        )
        .catch(gstinTaken);
      const after = await this.read(client, id);
      await this.log(
        client,
        auth,
        `Changed supplier ${after.name}`,
        id,
        before,
        after,
      );
      return after;
    });
  }

  setActive(auth: AuthContext, id: string, active: boolean) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const before = await this.read(client, id);
      await client.query('UPDATE supplier SET is_active = $2 WHERE id = $1', [
        id,
        active,
      ]);
      const after = await this.read(client, id);
      const action = `${active ? 'Turned on' : 'Deactivated'} supplier ${after.name}`;
      await this.log(client, auth, action, id, before, after);
      return after;
    });
  }

  private async read(client: ClientBase, id: string): Promise<SupplierItemDto> {
    const { rows } = await client.query(`${SELECT} WHERE id = $1`, [id]);
    if (!rows[0]) throw notFound('This supplier');
    return rows[0] as SupplierItemDto;
  }

  private log(
    client: ClientBase,
    auth: AuthContext,
    action: string,
    id: string,
    oldValue?: object,
    newValue?: object,
  ) {
    return this.audit.write(client, {
      orgId: auth.orgId,
      userId: auth.user.id,
      eventType: 'master',
      action,
      entityType: 'supplier',
      entityId: id,
      oldValue,
      newValue,
    });
  }
}
