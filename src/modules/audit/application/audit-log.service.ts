import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';
import { DatabaseService } from '../../../database/database.service.js';
import { maskText } from '../../../common/security/mask.js';
import { likeText, paged } from '../../../database/paged.js';
import {
  dbContext,
  type AuthContext,
} from '../../auth/application/auth-context.js';
import { UserDirectoryService } from '../../user-lookup/application/user-directory.service.js';
import type { AuditItemDto } from '../api/dto/audit-item.dto.js';
import type { ListAuditLogDto } from '../api/dto/list-audit-log.dto.js';
import { changes, csvCell } from './audit-text.js';
import { AuditService } from './audit.service.js';

const EXPORT_LIMIT = 10_000;

/** The words of the screen for the stored event types. */
const TYPE = `CASE
  WHEN event_type IN ('price','schedule','gst','import') THEN 'catalogue'
  WHEN event_type = 'bill_cancel' THEN 'bill'
  WHEN event_type = 'blocked' THEN 'refused'
  WHEN event_type = 'customer' THEN 'patient'
  WHEN event_type = 'settings' THEN 'store'
  WHEN event_type = 'master' AND entity_type = 'supplier' THEN 'purchase'
  WHEN event_type = 'master' THEN 'patient'
  ELSE event_type END`;

interface Row {
  id: string;
  at: Date;
  store_id: string | null;
  user_id: string | null;
  type: string;
  action: string;
  old_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
}

/** Reading the log of one owner (AUD-03). Writing stays in AuditService. */
@Injectable()
export class AuditLogService {
  constructor(
    private readonly database: DatabaseService,
    private readonly users: UserDirectoryService,
    private readonly audit: AuditService,
  ) {}

  list(auth: AuthContext, query: ListAuditLogDto) {
    return this.database.withContext(dbContext(auth), (client) =>
      this.page(client, auth, query),
    );
  }

  /** The filtered log as CSV, newest first. The export is logged too. */
  export(auth: AuthContext, query: ListAuditLogDto) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const { items } = await this.page(
        client,
        auth,
        Object.assign({}, query, {
          page: 1,
          pageSize: EXPORT_LIMIT,
          sortKey: 'at',
          sortDirection: 'desc',
        }),
      );
      await this.audit.write(client, {
        orgId: auth.orgId,
        storeId: auth.storeId,
        userId: auth.user.id,
        eventType: 'export',
        action: `Exported ${items.length} audit entries`,
      });
      const lines = items.map((i) => [
        i.at.toISOString(),
        i.storeName,
        i.userName,
        i.type,
        i.action,
        i.detail,
      ]);
      return [['At', 'Store', 'User', 'Type', 'Action', 'Detail'], ...lines]
        .map((cells) => cells.map(csvCell).join(','))
        .join('\r\n');
    });
  }

  private async page(
    client: ClientBase,
    auth: AuthContext,
    query: ListAuditLogDto,
  ) {
    const found = await client.query(
      'SELECT DISTINCT user_id FROM audit_log WHERE org_id = $1 AND user_id IS NOT NULL',
      [auth.orgId],
    );
    const names = await this.users.namesOf(
      client,
      found.rows.map((r) => r.user_id as string),
    );
    // Ids in the order of their names, to sort and filter by name.
    const byName = [...names].sort((a, b) => a[1].localeCompare(b[1]));
    const search = query.search?.toLowerCase() ?? '';
    const { items, total } = await paged<Row>(
      client,
      `SELECT id, created_at AS at, store_id, user_id, ${TYPE} AS type, action, old_value, new_value
       FROM audit_log
       WHERE org_id = $1
         AND ($2::text IS NULL OR ${TYPE} = $2)
         AND ($3::uuid[] IS NULL OR user_id = ANY ($3))
         AND ($4::uuid IS NULL OR store_id = $4)
         AND ($5::date IS NULL OR (created_at AT TIME ZONE 'Asia/Kolkata')::date >= $5)
         AND ($6::date IS NULL OR (created_at AT TIME ZONE 'Asia/Kolkata')::date <= $6)
         AND ($7 = '' OR action ILIKE '%' || $7 || '%' OR user_id = ANY ($8::uuid[]))
         AND $9::uuid[] IS NOT NULL`,
      [
        auth.orgId,
        query.type ?? null,
        query.userName
          ? byName
              .filter(([, name]) => name === query.userName)
              .map(([id]) => id)
          : null,
        query.storeId ?? null,
        query.from ?? null,
        query.to ?? null,
        likeText(search),
        byName
          .filter(([, name]) => name.toLowerCase().includes(search))
          .map(([id]) => id),
        byName.map(([id]) => id),
      ],
      Object.assign({}, query, {
        sortDirection: query.sortDirection ?? 'desc',
      }),
      { at: 'created_at', user: 'array_position($9::uuid[], user_id)' },
    );
    return {
      items: items.map((row): AuditItemDto => ({
        id: String(row.id),
        accountId: auth.orgId!,
        accountName: auth.organisationName,
        at: row.at,
        storeId: row.store_id,
        storeName: auth.stores.find((s) => s.id === row.store_id)?.name ?? '',
        userName: names.get(row.user_id ?? '') ?? '',
        type: row.type,
        // Rows written before contacts were masked are masked here.
        action: maskText(row.action),
        detail: maskText(changes(row.old_value, row.new_value)),
      })),
      total,
      users: [...new Set(byName.map(([, name]) => name))],
    };
  }
}
