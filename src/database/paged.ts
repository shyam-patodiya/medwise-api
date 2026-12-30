import type { ClientBase } from 'pg';
import type { ListQueryDto } from '../common/dto/list-query.dto.js';

/**
 * One page of a query, with the total of all pages.
 * `sorts` maps the sort keys a screen may send to columns, so no text of the request reaches the SQL.
 */
export async function paged<T>(
  client: ClientBase,
  sql: string,
  params: unknown[],
  query: ListQueryDto,
  sorts: Record<string, string>,
): Promise<{ items: T[]; total: number }> {
  const column = sorts[query.sortKey ?? ''] ?? Object.values(sorts)[0];
  const direction = query.sortDirection === 'desc' ? 'DESC' : 'ASC';
  const size = query.pageSize ?? 25;
  const count = await client.query(
    `SELECT count(*)::int AS total FROM (${sql}) AS counted`,
    params,
  );
  const { rows } = await client.query(
    `${sql} ORDER BY ${column} ${direction}, id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, size, ((query.page ?? 1) - 1) * size],
  );
  return { items: rows as T[], total: count.rows[0].total as number };
}

/** For LIKE and ILIKE: the text of the person is matched as it is written. */
export const likeText = (text: string) => text.replace(/[\\%_]/g, '\\$&');
