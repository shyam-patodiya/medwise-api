import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';

export interface StoreSummary {
  id: string;
  name: string;
  code: string;
  city: string;
}

export const DEFAULT_IDLE_MINUTES = 30;

@Injectable()
export class StoreAccessService {
  /** Active stores among the ids; null means every store of the owner. */
  async activeStores(
    client: ClientBase,
    ids: string[] | null,
  ): Promise<StoreSummary[]> {
    const { rows } = await client.query(
      `SELECT id, name, code, city FROM store
       WHERE status = 'active' AND ($1::uuid[] IS NULL OR id = ANY ($1::uuid[]))
       ORDER BY name`,
      [ids],
    );
    return rows;
  }

  /** store_setting is limited by store, so the store must be in the transaction context. */
  async idleMinutes(client: ClientBase, storeId: string): Promise<number> {
    const { rows } = await client.query(
      'SELECT session_timeout_min AS minutes FROM store_setting WHERE store_id = $1',
      [storeId],
    );
    return (rows[0]?.minutes as number | undefined) ?? DEFAULT_IDLE_MINUTES;
  }

  async organisation(
    client: ClientBase,
  ): Promise<{ name: string; active: boolean }> {
    const { rows } = await client.query(
      'SELECT name, status FROM organisation',
    );
    return {
      name: (rows[0]?.name as string | undefined) ?? '',
      active: rows[0]?.status === 'active',
    };
  }

  async pinLength(client: ClientBase, storeId: string): Promise<number> {
    const { rows } = await client.query(
      'SELECT pin_length AS length FROM store_setting WHERE store_id = $1',
      [storeId],
    );
    return (rows[0]?.length as number | undefined) ?? 4;
  }

  /** Items that follow the owner use this switch. */
  async looseSaleDefault(client: ClientBase): Promise<boolean> {
    const { rows } = await client.query(
      'SELECT loose_sale_default AS loose FROM organisation',
    );
    return rows[0]?.loose === true;
  }

  async labels(client: ClientBase): Promise<Record<string, string>> {
    const { rows } = await client.query('SELECT labels FROM organisation');
    return (rows[0]?.labels as Record<string, string> | undefined) ?? {};
  }
}
