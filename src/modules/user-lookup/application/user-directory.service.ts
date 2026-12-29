import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';

/** Names of users, for records another module keeps by user id. */
@Injectable()
export class UserDirectoryService {
  async namesOf(
    client: ClientBase,
    ids: string[],
  ): Promise<Map<string, string>> {
    const { rows } = await client.query(
      'SELECT id, name FROM app_user WHERE id = ANY ($1::uuid[])',
      [ids],
    );
    return new Map(rows.map((row) => [row.id as string, row.name as string]));
  }
}
