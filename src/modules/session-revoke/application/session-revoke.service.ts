import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';

/** Lets another module sign a user out inside its own transaction. */
@Injectable()
export class SessionRevokeService {
  async revokeUser(client: ClientBase, userId: string): Promise<void> {
    await client.query(
      'UPDATE user_session SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [userId],
    );
    // A change or recovery that was open must not outlive the access.
    await client.query(
      `UPDATE account_request SET cancelled_at = now()
       WHERE user_id = $1 AND completed_at IS NULL AND cancelled_at IS NULL`,
      [userId],
    );
  }
}
