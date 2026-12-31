import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';
import { maskContact, maskText } from '../../../common/security/mask.js';

export interface AuditEntry {
  orgId?: string | null;
  storeId?: string | null;
  userId?: string | null;
  eventType:
    | 'signin'
    | 'blocked'
    | 'user'
    | 'role'
    | 'store'
    | 'settings'
    | 'catalogue'
    | 'schedule'
    | 'gst'
    | 'price'
    | 'master'
    | 'customer'
    | 'opd'
    | 'export'
    | 'tax';
  action: string;
  entityType?: string;
  entityId?: string;
  oldValue?: object;
  newValue?: object;
  ipAddress?: string | null;
}

export interface AuditRow {
  id: number;
  userId: string | null;
  action: string;
  entityId: string | null;
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  createdAt: Date;
}

/** Sign-in contacts are stored masked (DEC-53 (7)). */
const masked = (key: string, value: unknown) =>
  (key === 'mobile' || key === 'email') && typeof value === 'string' && value
    ? maskContact(value)
    : value;

/** The only writer of audit_log. Pass the client of the change, so both commit together. */
@Injectable()
export class AuditService {
  async write(client: ClientBase, entry: AuditEntry): Promise<void> {
    await client.query(
      `INSERT INTO audit_log
         (org_id, store_id, user_id, event_type, action, entity_type, entity_id, old_value, new_value, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        entry.orgId ?? null,
        entry.storeId ?? null,
        entry.userId ?? null,
        entry.eventType,
        maskText(entry.action),
        entry.entityType ?? null,
        entry.entityId ?? null,
        entry.oldValue ? JSON.stringify(entry.oldValue, masked) : null,
        entry.newValue ? JSON.stringify(entry.newValue, masked) : null,
        entry.ipAddress || null,
      ],
    );
  }

  /** The latest entries of one type, newest first. */
  async history(client: ClientBase, eventType: AuditEntry['eventType']) {
    const { rows } = await client.query(
      `SELECT id, user_id AS "userId", action, entity_id AS "entityId",
              old_value AS "oldValue", new_value AS "newValue", created_at AS "createdAt"
       FROM audit_log WHERE event_type = $1 ORDER BY created_at DESC, id DESC LIMIT 100`,
      [eventType],
    );
    return rows as AuditRow[];
  }
}
