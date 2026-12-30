import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';

export interface SignInUser {
  id: string;
  orgId: string | null;
  name: string;
  mobile: string;
  status: 'active' | 'disabled';
  isPlatform: boolean;
  pinHash: string | null;
  /** The person set the PIN themself. */
  pinOwn: boolean;
  pinLocked: boolean;
  pinLockedForSec: number;
}

export const PIN_MAX_ATTEMPTS = 3;
const PIN_LOCK = `interval '5 minutes'`;

const COLUMNS = `id, org_id AS "orgId", name, mobile, status,
  is_platform AS "isPlatform", pin_hash AS "pinHash", pin_own AS "pinOwn",
  coalesce(pin_locked_until > now(), false) AS "pinLocked",
  coalesce(extract(epoch FROM pin_locked_until - now()), 0)::float8 AS "pinLockedForSec"`;

/** The app_user columns that signing in reads and writes. */
@Injectable()
export class UserSignInService {
  findById(client: ClientBase, id: string): Promise<SignInUser | null> {
    return this.one(client, 'id = $1', id);
  }

  findByMobile(client: ClientBase, mobile: string): Promise<SignInUser | null> {
    return this.one(client, 'mobile = $1', mobile);
  }

  /** An email belongs to one user (app_user_email_once), ignoring capitals. */
  findByEmail(client: ClientBase, email: string): Promise<SignInUser | null> {
    return this.one(client, 'lower(email) = lower($1)', email);
  }

  /** Active users among the given ids who have a PIN, for the counter switch. */
  async withPin(
    client: ClientBase,
    ids: string[],
  ): Promise<{ id: string; name: string; pinOwn: boolean }[]> {
    const { rows } = await client.query(
      `SELECT id, name, pin_own AS "pinOwn" FROM app_user
       WHERE id = ANY ($1::uuid[]) AND status = 'active' AND pin_hash IS NOT NULL
       ORDER BY name`,
      [ids],
    );
    return rows;
  }

  /** The person's own choice. Needs the owner's database context. */
  async setOwnPin(
    client: ClientBase,
    id: string,
    pinHash: string,
  ): Promise<void> {
    await client.query(
      `UPDATE app_user SET pin_hash = $2, pin_own = true, pin_failed_count = 0, pin_locked_until = NULL
       WHERE id = $1`,
      [id, pinHash],
    );
  }

  async markSignedIn(client: ClientBase, id: string): Promise<void> {
    await client.query(
      'UPDATE app_user SET last_sign_in_at = now() WHERE id = $1',
      [id],
    );
  }

  /**
   * Counts a PIN try before the PIN is checked, so parallel tries cannot slip
   * past the lock. Returns false while the user is locked.
   */
  async startPinAttempt(client: ClientBase, id: string): Promise<boolean> {
    const { rowCount } = await client.query(
      `UPDATE app_user SET
         pin_failed_count = CASE WHEN pin_locked_until IS NULL THEN pin_failed_count + 1 ELSE 1 END,
         pin_locked_until = CASE WHEN pin_locked_until IS NULL AND pin_failed_count + 1 >= $2
                                 THEN now() + ${PIN_LOCK} END
       WHERE id = $1 AND (pin_locked_until IS NULL OR pin_locked_until <= now())`,
      [id, PIN_MAX_ATTEMPTS],
    );
    return rowCount === 1;
  }

  async clearPinAttempts(client: ClientBase, id: string): Promise<void> {
    await client.query(
      'UPDATE app_user SET pin_failed_count = 0, pin_locked_until = NULL WHERE id = $1',
      [id],
    );
  }

  private async one(
    client: ClientBase,
    where: string,
    value: string,
  ): Promise<SignInUser | null> {
    const { rows } = await client.query(
      `SELECT ${COLUMNS} FROM app_user WHERE ${where} LIMIT 2`,
      [value],
    );
    return rows.length === 1 ? (rows[0] as SignInUser) : null;
  }
}
