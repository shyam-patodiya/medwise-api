import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';

export interface SignInUser {
  id: string;
  orgId: string | null;
  name: string;
  mobile: string;
  status: 'pending_approval' | 'invited' | 'active' | 'disabled';
  /** Changes with every change of an invitation. */
  invitationId: string;
  email: string | null;
  mobileConfirmed: boolean;
  emailConfirmed: boolean;
  activatedAt: Date | null;
  recoveryWaitSec: number;
  isPlatform: boolean;
  pinHash: string | null;
  /** The person set the PIN themself. */
  pinOwn: boolean;
  pinLocked: boolean;
  pinLockedForSec: number;
}

export const PIN_MAX_ATTEMPTS = 3;
const PIN_LOCK = `interval '5 minutes'`;

const COLUMNS = `invitation_id AS "invitationId", id, org_id AS "orgId", name, mobile, status, email,
  mobile_confirmed_at IS NOT NULL AS "mobileConfirmed",
  email_confirmed_at IS NOT NULL AS "emailConfirmed", activated_at AS "activatedAt",
  coalesce(extract(epoch FROM recovery_wait_until - now()), 0)::float8 AS "recoveryWaitSec",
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
    return this.one(
      client,
      "id = contact_holder('mobile', $1) AND mobile = $1",
      mobile,
    );
  }

  /** The holder of the email, ignoring capitals. */
  findByEmail(client: ClientBase, email: string): Promise<SignInUser | null> {
    return this.one(
      client,
      "id = contact_holder('email', $1) AND lower(email) = lower($1)",
      email,
    );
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

  /** An invited person with an invitation that is still open. */
  async findInvited(
    client: ClientBase,
    type: 'mobile' | 'email',
    value: string,
  ): Promise<SignInUser | null> {
    const where =
      type === 'email'
        ? "id = contact_holder('email', $1) AND lower(email) = lower($1)"
        : "id = contact_holder('mobile', $1) AND mobile = $1";
    return this.one(
      client,
      `${where} AND status = 'invited' AND invited_until > now()`,
      value,
    );
  }

  /** Stores a contact that the person has just confirmed. */
  async setContact(
    client: ClientBase,
    id: string,
    type: 'mobile' | 'email',
    value: string,
  ): Promise<void> {
    await client.query(
      `UPDATE app_user SET ${type} = $2, ${type}_confirmed_at = now() WHERE id = $1`,
      [id, value],
    );
  }

  async unconfirm(
    client: ClientBase,
    id: string,
    type: 'mobile' | 'email',
  ): Promise<void> {
    await client.query(
      `UPDATE app_user SET ${type}_confirmed_at = NULL WHERE id = $1`,
      [id],
    );
  }

  async activate(
    client: ClientBase,
    id: string,
    invitationId: string,
    type: 'mobile' | 'email',
    pinHash: string,
  ): Promise<boolean> {
    // Only the invitation that was checked: a change or cancellation in between wins.
    const { rowCount } = await client.query(
      `UPDATE app_user SET status = 'active', ${type}_confirmed_at = now(), pin_hash = $2, pin_own = true,
         activated_at = coalesce(activated_at, now()), invited_until = NULL,
         pin_failed_count = 0, pin_locked_until = NULL
       WHERE id = $1 AND invitation_id = $3 AND status = 'invited'`,
      [id, pinHash, invitationId],
    );
    return rowCount === 1;
  }

  /** Counts a wrong try of a recovery and sets the wait after the free tries. */
  async recoveryFailed(
    client: ClientBase,
    id: string,
    freeTries: number,
    waitMinutes: number[],
  ): Promise<number> {
    const { rows } = await client.query(
      `UPDATE app_user SET recovery_failed_count = recovery_failed_count + 1,
         recovery_wait_until = CASE WHEN recovery_failed_count + 1 >= $2 THEN
           now() + make_interval(mins => ($3::int[])[least(recovery_failed_count + 2 - $2, cardinality($3::int[]))]) END
       WHERE id = $1 RETURNING recovery_failed_count AS count`,
      [id, freeTries, waitMinutes],
    );
    return rows[0].count as number;
  }

  async clearRecoveryFailures(client: ClientBase, id: string): Promise<void> {
    await client.query(
      'UPDATE app_user SET recovery_failed_count = 0, recovery_wait_until = NULL WHERE id = $1',
      [id],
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
