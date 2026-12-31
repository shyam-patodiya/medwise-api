import { createHash, randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { ClientBase, PoolClient } from 'pg';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import { notFound } from '../../../common/errors/record-errors.js';
import { maskContact } from '../../../common/security/mask.js';
import {
  hashSecret,
  verifySecret,
} from '../../../common/security/secret-hash.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { RefusalService } from '../../audit/application/refusal.service.js';
import { AccessService } from '../../role/application/access.service.js';
import { StoreAccessService } from '../../store/application/store-access.service.js';
import { contactTaken } from '../../user/application/user-errors.js';
import {
  UserSignInService,
  type SignInUser,
} from '../../user/application/user-sign-in.service.js';
import type {
  ApproveRecoveryDto,
  RecoveryPinDto,
  RecoveryStartDto,
  RecoveryVerifyDto,
} from '../api/dto/account.dto.js';
import { AccountCompletionService } from './account-completion.service.js';
import { ACCOUNT_POLICY } from './account-policy.js';
import { dbContext, type AuthContext } from './auth-context.js';
import { CodesService, type ContactType } from './codes.service.js';
import { normalise } from './contacts.js';

/** No letters or digits that are easy to confuse when read aloud. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const referenceHash = (reference: string) =>
  createHash('sha256').update(reference.toUpperCase()).digest('hex');

interface RecoveryRow {
  id: string;
  userId: string;
  orgId: string;
  type: ContactType | null;
  newValue: string | null;
  newConfirmed: boolean;
  approved: boolean;
}

const notOpen = () =>
  new ApiException(
    422,
    'RECOVERY_NOT_OPEN',
    'This request number is not open. Ask the Owner to start a new recovery.',
    'reference',
  );

/** DEC-54: the Owner only starts a recovery. The person finishes it. */
@Injectable()
export class RecoveryService {
  constructor(
    private readonly database: DatabaseService,
    private readonly users: UserSignInService,
    private readonly access: AccessService,
    private readonly stores: StoreAccessService,
    private readonly codes: CodesService,
    private readonly completion: AccountCompletionService,
    private readonly audit: AuditService,
    private readonly refusals: RefusalService,
  ) {}

  // ------------------------------------------------------------ the Owner and the second approver

  async start(auth: AuthContext, userId: string) {
    if (userId === auth.user.id) {
      return this.refusals.refuse(
        auth,
        'You cannot start a recovery of your own account.',
      );
    }
    const reference = Array.from(
      { length: 10 },
      () => ALPHABET[randomInt(ALPHABET.length)],
    ).join('');
    return this.database.withContext(dbContext(auth), async (client) => {
      const target = await this.users.findById(client, userId);
      if (!target || target.orgId !== auth.orgId) throw notFound('The user');
      const assignments = await this.access.assignments(client, userId);
      if (assignments.some((a) => a.template === 'owner')) {
        return this.refusals.refuse(
          auth,
          'An Owner who has lost both contacts is recovered by Logicwise.',
        );
      }
      if (target.status !== 'active') {
        throw new ApiException(
          409,
          'REQUEST_NOT_OPEN',
          'Only an active person can be recovered. Send a new invitation instead.',
        );
      }
      await this.cancelOpen(client, userId);
      const { rows } = await client.query(
        `INSERT INTO account_request (org_id, user_id, kind, reference_hash, started_by, expires_at)
         VALUES ($1, $2, 'recovery', $3, $4, now() + make_interval(hours => $5))
         RETURNING id, expires_at AS "expiresAt"`,
        [
          auth.orgId,
          userId,
          referenceHash(reference),
          auth.user.id,
          ACCOUNT_POLICY.recoveryHours,
        ],
      );
      await this.write(
        client,
        auth.orgId,
        auth.user.id,
        userId,
        `Started a recovery for ${target.name}`,
      );
      return {
        recoveryId: rows[0].id as string,
        reference,
        expiresAt: rows[0].expiresAt as Date,
      };
    });
  }

  cancel(auth: AuthContext, userId: string): Promise<void> {
    return this.database.withContext(dbContext(auth), async (client) => {
      if (!(await this.cancelOpen(client, userId))) {
        throw notFound('The recovery');
      }
      await this.write(
        client,
        auth.orgId,
        auth.user.id,
        userId,
        'Cancelled a recovery',
      );
    });
  }

  list(auth: AuthContext) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const { rows } = await client.query(
        `SELECT id, user_id AS "userId", started_by AS "startedBy", started_at AS "startedAt",
                expires_at AS "expiresAt", new_value AS "newValue",
                new_confirmed_at IS NOT NULL AS confirmed,
                CASE WHEN approved_at IS NOT NULL THEN 'approved'
                     WHEN new_confirmed_at IS NOT NULL THEN 'awaiting_approval' ELSE 'started' END AS state
         FROM account_request
         WHERE kind = 'recovery' AND completed_at IS NULL AND cancelled_at IS NULL AND expires_at > now()
         ORDER BY started_at DESC`,
      );
      const items = [];
      for (const row of rows) {
        const [user, starter] = [
          await this.users.findById(client, row.userId),
          await this.users.findById(client, row.startedBy),
        ];
        items.push({
          recoveryId: row.id as string,
          userId: row.userId as string,
          userName: user?.name ?? '',
          startedByName: starter?.name ?? '',
          startedAt: row.startedAt as Date,
          expiresAt: row.expiresAt as Date,
          state: row.state as string,
          // Only a contact that the person has proved with a code.
          newContact: row.confirmed
            ? maskContact(row.newValue as string)
            : null,
        });
      }
      return items;
    });
  }

  /** DEC-55 (b): the second person for a recovery without a PIN. */
  approve(
    auth: AuthContext,
    recoveryId: string,
    { howChecked, newContact }: ApproveRecoveryDto,
  ) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const { rows } = await client.query(
        `SELECT user_id AS "userId", started_by AS "startedBy", started_at AS "startedAt",
                new_value AS "newValue", new_confirmed_at IS NOT NULL AS waiting, approved_at IS NOT NULL AS approved
         FROM account_request
         WHERE id = $1 AND kind = 'recovery' AND completed_at IS NULL AND cancelled_at IS NULL
           AND expires_at > now() FOR UPDATE`,
        [recoveryId],
      );
      const request = rows[0];
      if (!request) throw notFound('The recovery');
      if (!request.waiting || request.approved) {
        throw new ApiException(
          409,
          'REQUEST_NOT_OPEN',
          'This recovery is not waiting for an approval.',
        );
      }
      if (newContact !== maskContact(request.newValue)) {
        throw new ApiException(
          409,
          'REQUEST_NOT_OPEN',
          'The new contact is not the one you checked. Look again.',
          'newContact',
        );
      }
      const approver = (await this.users.findById(client, auth.user.id))!;
      const refuse = (message: string) => this.refusals.refuse(auth, message);
      if (approver.id === request.userId || approver.id === request.startedBy) {
        return refuse(
          'The second approver is another person than the employee and whoever started the recovery.',
        );
      }
      if (!auth.byCode) {
        return refuse('Sign in with your own code to approve a recovery.');
      }
      if (!approver.emailConfirmed && !approver.mobileConfirmed) {
        return refuse('Confirm a sign-in contact of your own first.');
      }
      const established = new Date(request.startedAt);
      established.setDate(
        established.getDate() - ACCOUNT_POLICY.approverAccountAgeDays,
      );
      if (!approver.activatedAt || approver.activatedAt > established) {
        return refuse(
          `Your account must be at least ${ACCOUNT_POLICY.approverAccountAgeDays} days older than the recovery.`,
        );
      }
      if (!(await this.mayEditEveryStore(client, auth, request.userId))) {
        return refuse(
          'You need the right to edit users in every store of this person.',
        );
      }
      await client.query(
        `UPDATE account_request SET approved_by = $2, approved_at = now(), how_checked = $3 WHERE id = $1`,
        [recoveryId, approver.id, howChecked],
      );
      await this.write(
        client,
        auth.orgId,
        approver.id,
        request.userId,
        `Approved a recovery to ${newContact}. Checked: ${howChecked}`,
      );
    });
  }

  // ------------------------------------------------------------ the person, without a session

  async contact(dto: RecoveryStartDto, ip?: string) {
    const { request, user } = await this.find(dto.reference);
    const value = normalise(dto.type, dto.value);
    // Once a contact is confirmed, the recovery stays with it. Another one needs a new recovery.
    if (
      request.newConfirmed &&
      (request.type !== dto.type || request.newValue !== value)
    ) {
      await this.failed(user, 'Another contact after one was confirmed', ip);
      throw notOpen();
    }
    await this.database.withAuth(async (client) => {
      const set = await client.query(
        `UPDATE account_request SET contact_type = $2, new_value = $3
         WHERE id = $1 AND (new_confirmed_at IS NULL OR (contact_type = $2 AND new_value = $3))`,
        [request.id, dto.type, value],
      );
      if (set.rowCount !== 1) throw notOpen();
      await this.write(
        client,
        user.orgId,
        user.id,
        user.id,
        `Asked to recover with ${maskContact(value)}`,
        ip,
      );
    });
    await this.codes.send(
      { purpose: 'recovery', requestId: request.id, to: value },
      dto.type,
    );
    return { sentTo: maskContact(value) };
  }

  async verify(dto: RecoveryVerifyDto, ip?: string) {
    const { request, user } = await this.find(dto.reference);
    const codeId = await this.checkCode(request, user, dto.code, ip);
    if (dto.pin === undefined) {
      await this.database.withAuth(async (client) => {
        await this.codes.consume(client, codeId);
        const confirmed = await client.query(
          'UPDATE account_request SET new_confirmed_at = now() WHERE id = $1 AND new_value = $2',
          [request.id, request.newValue],
        );
        if (confirmed.rowCount !== 1) throw notOpen();
        await this.write(
          client,
          user.orgId,
          user.id,
          user.id,
          'Confirmed the new contact; waiting for a second approver',
          ip,
        );
      });
      return { state: 'awaiting_approval' as const };
    }
    const right =
      !!user.pinHash &&
      user.pinOwn &&
      (await verifySecret(dto.pin, user.pinHash));
    if (!right) {
      await this.failed(user, 'Wrong PIN in a recovery', ip);
      throw new ApiException(422, 'PIN_WRONG', 'The PIN is wrong.', 'pin');
    }
    await this.complete(request, user, codeId, null, ip);
    return { state: 'completed' as const };
  }

  /** After the second approval: a fresh code to the same contact, and a new PIN. */
  async setPin(dto: RecoveryPinDto, ip?: string) {
    const { request, user } = await this.find(dto.reference);
    if (!request.approved) {
      throw new ApiException(
        409,
        'REQUEST_NOT_OPEN',
        'This recovery is not approved yet.',
      );
    }
    const codeId = await this.checkCode(request, user, dto.code, ip);
    const length = await this.pinLength(user);
    if (dto.newPin.length !== length) {
      throw new ApiException(
        400,
        'VALIDATION',
        `The PIN must be ${length} digits.`,
        'newPin',
      );
    }
    await this.complete(
      request,
      user,
      codeId,
      await hashSecret(dto.newPin),
      ip,
    );
    return { state: 'completed' as const };
  }

  // ------------------------------------------------------------ inside

  private async checkCode(
    request: RecoveryRow,
    user: SignInUser,
    code: string,
    ip?: string,
  ): Promise<string> {
    if (!request.newValue) throw notOpen();
    try {
      return await this.codes.check(
        { purpose: 'recovery', requestId: request.id, to: request.newValue },
        code,
      );
    } catch (error) {
      await this.failed(user, 'Wrong code in a recovery', ip);
      throw error;
    }
  }

  private async find(reference: string) {
    const found = await this.database.withAuth(async (client) => {
      const { rows } = await client.query(
        `SELECT id, user_id AS "userId", org_id AS "orgId", contact_type AS type, new_value AS "newValue",
                new_confirmed_at IS NOT NULL AS "newConfirmed", approved_at IS NOT NULL AS approved
         FROM account_request
         WHERE reference_hash = $1 AND kind = 'recovery' AND completed_at IS NULL
           AND cancelled_at IS NULL AND expires_at > now()`,
        [referenceHash(reference)],
      );
      const request = rows[0] as RecoveryRow | undefined;
      const user =
        request && (await this.users.findById(client, request.userId));
      return user && user.status === 'active'
        ? { request: request!, user }
        : null;
    });
    if (!found) throw notOpen();
    if (found.user.recoveryWaitSec > 0) {
      throw new ApiException(
        429,
        'RECOVERY_WAIT',
        'Too many wrong tries. Wait before you try again.',
        null,
        Math.ceil(found.user.recoveryWaitSec),
      );
    }
    return found;
  }

  /** DEC-55 (a): after three wrong tries, a wait that grows. Ordinary sign-in is not touched. */
  private async failed(user: SignInUser, action: string, ip?: string) {
    await this.database.withAuth(async (client) => {
      const count = await this.users.recoveryFailed(
        client,
        user.id,
        ACCOUNT_POLICY.wrongTries,
        ACCOUNT_POLICY.waitMinutes,
      );
      await this.write(
        client,
        user.orgId,
        user.id,
        user.id,
        `${action} (wrong try ${count})`,
        ip,
      );
    });
  }

  private async complete(
    request: RecoveryRow,
    user: SignInUser,
    codeId: string,
    newPinHash: string | null,
    ip?: string,
  ) {
    const type = request.type!;
    const value = request.newValue!;
    await this.database
      .withAuth(async (client) => {
        await this.codes.consume(client, codeId);
        const done = await client.query(
          `UPDATE account_request SET completed_at = now()
           WHERE id = $1 AND completed_at IS NULL AND cancelled_at IS NULL AND expires_at > now()`,
          [request.id],
        );
        if (done.rowCount !== 1) throw notOpen();
        // DEC-55 (c): only the contact just confirmed opens the account.
        await this.users.setContact(client, user.id, type, value);
        await this.users.unconfirm(
          client,
          user.id,
          type === 'email' ? 'mobile' : 'email',
        );
        if (newPinHash) await this.users.setOwnPin(client, user.id, newPinHash);
        await this.users.clearRecoveryFailures(client, user.id);
        await this.completion.endAccess(client, user, value);
        const old = type === 'email' ? user.email : user.mobile;
        await this.write(
          client,
          user.orgId,
          user.id,
          user.id,
          `Recovered the account: sign-in ${type} from ${old ? maskContact(old) : 'none'} to ${maskContact(value)}`,
          ip,
        );
      })
      .catch(contactTaken);
    this.completion.tellPreviousContacts(
      user,
      'Your Medwise account was recovered with a new sign-in contact. If you did not do this, tell your pharmacy Owner.',
    );
  }

  private async pinLength(user: SignInUser): Promise<number> {
    const context = { orgId: user.orgId!, userId: user.id, storeIds: [] };
    return this.database.withContext(context, async (client) => {
      const assignments = await this.access.assignments(client, user.id);
      const [store] = await this.stores.activeStores(
        client,
        assignments.some((a) => a.storeId === null)
          ? null
          : assignments.map((a) => a.storeId!),
      );
      if (!store) return 4;
      await client.query(`SELECT set_config('app.store_ids', $1, true)`, [
        `{${store.id}}`,
      ]);
      return this.stores.pinLength(client, store.id);
    });
  }

  private async mayEditEveryStore(
    client: ClientBase,
    auth: AuthContext,
    userId: string,
  ): Promise<boolean> {
    if (auth.isOwner) return true;
    const own = await this.access.assignments(client, auth.user.id);
    const theirs = await this.access.assignments(client, userId);
    if (!theirs.length || theirs.some((a) => a.storeId === null)) return false;
    for (const { storeId } of theirs) {
      const rights = await this.access.rights(
        client,
        own
          .filter((a) => a.storeId === null || a.storeId === storeId)
          .map((a) => a.roleId),
      );
      if (!rights.users?.includes('edit')) return false;
    }
    return true;
  }

  private async cancelOpen(client: ClientBase, userId: string) {
    const { rowCount } = await client.query(
      `UPDATE account_request SET cancelled_at = now()
       WHERE user_id = $1 AND kind = 'recovery' AND completed_at IS NULL AND cancelled_at IS NULL`,
      [userId],
    );
    return !!rowCount;
  }

  private write(
    client: ClientBase | PoolClient,
    orgId: string | null,
    actorId: string,
    userId: string,
    action: string,
    ipAddress?: string,
  ) {
    return this.audit.write(client, {
      orgId,
      userId: actorId,
      eventType: 'user',
      action,
      entityType: 'app_user',
      entityId: userId,
      ipAddress,
    });
  }
}
