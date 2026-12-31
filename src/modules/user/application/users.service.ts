import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import { notFound, stale } from '../../../common/errors/record-errors.js';
import { likeText } from '../../../database/paged.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { RefusalService } from '../../audit/application/refusal.service.js';
import {
  dbContext,
  type AuthContext,
} from '../../auth/application/auth-context.js';
import { SessionRevokeService } from '../../session-revoke/application/session-revoke.service.js';
import {
  AccessService,
  type UserAssignment,
} from '../../role/application/access.service.js';
import { canApprove, canGrant } from '../../role/application/grant-policy.js';
import type { PermissionAction } from '../../role/application/permissions.js';
import {
  RolesService,
  type Role,
} from '../../role/application/roles.service.js';
import { contactTaken } from './user-errors.js';
import type { CreateUserDto } from '../api/dto/create-user.dto.js';
import type { UpdateUserDto } from '../api/dto/update-user.dto.js';
import type { ApproveInvitationDto } from '../api/dto/approve-invitation.dto.js';

interface UserRow {
  id: string;
  name: string;
  mobile: string;
  email: string | null;
  pharmacistLicenceNo: string | null;
  status: 'pending_approval' | 'invited' | 'active' | 'disabled';
  invitationId: string;
  invitedByName: string | null;
  approvedByName: string | null;
  approvedAt: Date | null;
  neverUsed: boolean;
  invitedById: string | null;
  contactPhone: string | null;
  invitedUntil: Date | null;
  hasPin: boolean;
  pinOwn: boolean;
  licenceHistory: {
    at: string;
    byName: string;
    from: string;
    to: string;
  }[];
  lastSignInAt: Date | null;
  rowVersion: number;
}

const COLUMNS = `id, name, mobile, email, pharmacist_licence_no AS "pharmacistLicenceNo",
  status, invitation_id AS "invitationId", invited_by AS "invitedById", approved_at AS "approvedAt",
  (SELECT i.name FROM app_user i WHERE i.id = app_user.invited_by) AS "invitedByName",
  (SELECT a.name FROM app_user a WHERE a.id = app_user.approved_by) AS "approvedByName",
  activated_at IS NULL AND last_sign_in_at IS NULL AS "neverUsed", contact_phone AS "contactPhone", invited_until AS "invitedUntil",
  pin_hash IS NOT NULL AS "hasPin", pin_own AS "pinOwn",
  (SELECT coalesce(json_agg(json_build_object('at', h.changed_at, 'byName', b.name,
            'from', coalesce(h.from_licence, ''), 'to', coalesce(h.to_licence, ''))
          ORDER BY h.changed_at, h.id), '[]'::json)
     FROM user_licence_history h JOIN app_user b ON b.id = h.changed_by
     WHERE h.user_id = app_user.id) AS "licenceHistory", last_sign_in_at AS "lastSignInAt",
  row_version AS "rowVersion"`;

/** An invitation is open for this long (DEC-55 (a), approved provisionally). */
const INVITATION_DAYS = 7;

/** Managing the people of an owner. */
@Injectable()
export class UsersService {
  constructor(
    private readonly database: DatabaseService,
    private readonly access: AccessService,
    private readonly roles: RolesService,
    private readonly sessions: SessionRevokeService,
    private readonly audit: AuditService,
    private readonly refusals: RefusalService,
  ) {}

  /** Users of the store of the session. */
  list(
    auth: AuthContext,
    page: { cursor?: string; limit?: number; search?: string },
  ) {
    const limit = page.limit ?? 50;
    return this.database.withContext(dbContext(auth), async (client) => {
      const ids = await this.access.userIdsOfStore(client, auth.storeId!);
      const matching = `id = ANY ($1::uuid[])
        AND (name ILIKE $2 OR mobile LIKE $2 OR email ILIKE $2)`;
      const params = [ids, `%${likeText(page.search ?? '')}%`];
      const count = await client.query(
        `SELECT count(*)::int AS total FROM app_user WHERE ${matching}`,
        params,
      );
      const { rows } = await client.query(
        `SELECT ${COLUMNS} FROM app_user
         WHERE ${matching} AND ($3::uuid IS NULL OR id > $3)
         ORDER BY id LIMIT $4`,
        [...params, page.cursor ?? null, limit + 1],
      );
      const users = (rows as UserRow[]).slice(0, limit);
      const assignments = await this.access.assignmentsOf(
        client,
        users.map((u) => u.id),
      );
      const approvers = await this.access.approverIds(
        client,
        users.map((user) => user.id),
      );
      return {
        items: users.map((user) =>
          withAssignments(user, assignments, approvers),
        ),
        total: count.rows[0].total as number,
        nextCursor: rows.length > limit ? users[users.length - 1].id : null,
      };
    });
  }

  async create(auth: AuthContext, dto: CreateUserDto) {
    if (dto.pin) return this.refusePin(auth);
    if (!dto.email) {
      throw new ApiException(
        400,
        'VALIDATION',
        'Enter an email address. The invitation code cannot be sent by SMS yet.',
        'email',
      );
    }
    return this.database.withContext(dbContext(auth), async (client) => {
      const role = await this.assignable(client, auth, 'create', dto);
      needsLicence(role, dto.pharmacistLicenceNo ?? null);
      this.onlyOwnerLicence(auth, null, dto.pharmacistLicenceNo ?? null);
      const { rows } = await client
        .query(
          // No access until the person has confirmed a contact and set a PIN (DEC-54).
          `INSERT INTO app_user (org_id, name, mobile, email, pharmacist_licence_no, contact_phone, status,
             invited_until, mobile_confirmed_at, email_confirmed_at, activated_at, invited_by, approved_by, approved_at)
           VALUES ($1, $2, $3, $4, $5, $6, $8, now() + make_interval(days => $7), NULL, NULL, NULL,
             $9, $10, CASE WHEN $10::uuid IS NOT NULL THEN now() END)
           RETURNING id`,
          [
            auth.orgId,
            dto.name,
            dto.mobile,
            dto.email ?? null,
            dto.pharmacistLicenceNo ?? null,
            dto.contactPhone ?? null,
            INVITATION_DAYS,
            // DEC-56: only an Owner may invite without a second look.
            auth.isOwner ? 'invited' : 'pending_approval',
            auth.user.id,
            auth.isOwner ? auth.user.id : null,
          ],
        )
        .catch(contactTaken);
      const id = rows[0].id as string;
      await this.assign(client, auth, id, role.id, dto.storeIds);
      await this.keepLicence(
        client,
        auth,
        id,
        null,
        dto.pharmacistLicenceNo ?? null,
      );
      const user = await this.read(client, id);
      await this.log(client, auth, `Added user ${user.name}`, id, {
        newValue: user,
      });
      return user;
    });
  }

  /** DEC-55 (d): the inviter or an Owner corrects an invitation that was never used. */
  correct(auth: AuthContext, id: string, dto: UpdateUserDto) {
    return this.update(auth, id, dto, true);
  }

  update(
    auth: AuthContext,
    id: string,
    dto: UpdateUserDto,
    correcting = false,
  ) {
    if (!dto.roleId !== !dto.storeIds) {
      throw new ApiException(
        400,
        'VALIDATION',
        'Send the role and the stores together.',
        dto.roleId ? 'storeIds' : 'roleId',
      );
    }
    return this.database.withContext(dbContext(auth), async (client) => {
      const before = await this.manageable(client, auth, id, 'edit');
      if (before.rowVersion !== dto.rowVersion) throw stale();
      const invitee = isInvitee(before.status);
      if (correcting) {
        if (!invitee || !before.neverUsed) throw notInvited();
        if (!auth.isOwner && before.invitedById !== auth.user.id) {
          return this.refusals.refuse(
            auth,
            'Only the person who invited, or an Owner, can correct this invitation.',
          );
        }
      }
      // DEC-53: only the person changes the contact that signs them in.
      const email =
        dto.email === undefined
          ? undefined
          : (dto.email?.toLowerCase() ?? null);
      const newMobile =
        dto.mobile !== undefined && dto.mobile !== before.mobile;
      const newEmail =
        email !== undefined && email !== (before.email?.toLowerCase() ?? null);
      if (!correcting && (newMobile || newEmail)) {
        return this.refusals.refuse(
          auth,
          'Only the person can change the mobile number or email that signs them in.',
        );
      }
      const licence =
        dto.pharmacistLicenceNo === undefined
          ? before.pharmacistLicenceNo
          : dto.pharmacistLicenceNo;

      this.onlyOwnerLicence(auth, before.pharmacistLicenceNo, licence);

      let roleIds = before.assignments.map((a) => a.roleId);
      let role: Role | undefined;
      if (dto.roleId) {
        if (before.assignments.some((a) => a.template === 'owner')) {
          return this.refusals.refuse(auth, "The Owner's role cannot change.");
        }
        role = await this.assignable(client, auth, 'edit', {
          roleId: dto.roleId,
          storeIds: dto.storeIds!,
        });
        roleIds = [role.id];
      }
      for (const roleId of new Set(roleIds)) {
        needsLicence(await this.roles.find(client, roleId), licence);
      }

      if (correcting && email === null) throw noEmail();
      const { rowCount } = await client
        .query(
          `UPDATE app_user SET name = $3, contact_phone = $4, pharmacist_licence_no = $5,
             mobile = $6, email = $7
           WHERE id = $1 AND row_version = $2`,
          [
            id,
            dto.rowVersion,
            dto.name ?? before.name,
            dto.contactPhone === undefined
              ? before.contactPhone
              : dto.contactPhone,
            licence,
            newMobile && correcting ? dto.mobile : before.mobile,
            newEmail && correcting ? email : before.email,
          ],
        )
        .catch(contactTaken);
      if (rowCount !== 1) throw stale();
      if (role) await this.assign(client, auth, id, role.id, dto.storeIds!);
      await this.keepLicence(
        client,
        auth,
        id,
        before.pharmacistLicenceNo,
        licence,
      );
      let after = await this.read(client, id);
      if (invitee && invitationDetails(before) !== invitationDetails(after)) {
        await this.reopen(client, auth, id);
        after = await this.read(client, id);
      }
      await this.log(client, auth, `Changed user ${after.name}`, id, {
        oldValue: before,
        newValue: after,
      });
      return after;
    });
  }

  /** DEC-53 (5): nobody chooses the PIN of another person. The attempt is logged. */
  refusePin(auth: AuthContext): Promise<never> {
    return this.refusals.refuse(
      auth,
      'Nobody can choose a PIN for a person. Each person sets their own.',
    );
  }

  /** Clears a PIN, so that the person sets a new one after a sign-in with a code. */
  async resetPin(auth: AuthContext, id: string): Promise<void> {
    await this.database.withContext(dbContext(auth), async (client) => {
      const user = await this.manageable(client, auth, id, 'edit');
      if (user.approves && !auth.isOwner) {
        return this.refusals.refuse(
          auth,
          'Only the Owner starts a PIN reset for a pharmacist.',
        );
      }
      await client.query(
        `UPDATE app_user SET pin_hash = NULL, pin_own = false, pin_failed_count = 0, pin_locked_until = NULL
         WHERE id = $1`,
        [id],
      );
      // The next session starts with a code, so only this person can set the PIN.
      await this.sessions.revokeUser(client, id);
      await this.log(client, auth, `Reset the PIN of ${user.name}`, id, {});
    });
  }

  /**
   * Sends the invitation again. The contacts stay as they were typed, so nobody
   * can point the invitation of a person at an address of their own.
   * While it is open its end stays the same; after that it is a new invitation (ADR 0020).
   */
  invite(auth: AuthContext, id: string) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const user = await this.manageable(client, auth, id, 'create');
      if (!isInvitee(user.status)) throw notInvited();
      const { rows } = await client.query(
        `SELECT coalesce(invited_until <= now(), true) AS over FROM app_user WHERE id = $1`,
        [id],
      );
      const over = rows[0].over as boolean;
      if (!over && user.status === 'pending_approval') {
        throw new ApiException(
          409,
          'REQUEST_NOT_OPEN',
          'This invitation waits for the Owner. It can be used only after the approval.',
        );
      }
      if (over) {
        // An approval was for the time that is over. Only an Owner renews it.
        const renewed = user.status === 'invited' && auth.isOwner;
        await client
          .query(
            `UPDATE app_user SET status = $2, invitation_id = uuid_v7(),
               invited_until = now() + make_interval(days => $3),
               approved_by = $4, approved_at = CASE WHEN $4::uuid IS NOT NULL THEN now() END
             WHERE id = $1`,
            [
              id,
              renewed ? 'invited' : 'pending_approval',
              INVITATION_DAYS,
              renewed ? auth.user.id : null,
            ],
          )
          .catch(contactTaken);
      } else {
        // The details are unchanged, so an approval stays. Earlier codes stop working.
        await client.query(
          'UPDATE app_user SET invitation_id = uuid_v7() WHERE id = $1',
          [id],
        );
      }
      await this.log(client, auth, `Invited ${user.name} again`, id, {});
      return this.read(client, id);
    });
  }

  /** DEC-56: the Owner approves exactly the invitation that was shown. */
  approve(auth: AuthContext, id: string, dto: ApproveInvitationDto) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const user = await this.read(client, id, 'FOR UPDATE');
      const { rowCount } = await client.query(
        `UPDATE app_user SET status = 'invited', approved_by = $3, approved_at = now(), approval_note = $4,
           invited_until = now() + make_interval(days => $5)
         WHERE id = $1 AND invitation_id = $2 AND status = 'pending_approval' AND invited_until > now()`,
        [id, dto.invitationId, auth.user.id, dto.howChecked, INVITATION_DAYS],
      );
      if (rowCount !== 1) {
        throw new ApiException(
          409,
          'REQUEST_NOT_OPEN',
          'This invitation changed, ran out or is not waiting. Look at it again.',
        );
      }
      const after = await this.read(client, id);
      await this.log(
        client,
        auth,
        `Approved the invitation of ${user.name}`,
        id,
        {
          newValue: {
            invitedBy: user.invitedByName,
            approvedBy: auth.user.name,
            mobile: after.mobile,
            email: after.email,
            assignments: after.assignments,
            howChecked: dto.howChecked,
          },
        },
      );
      return after;
    });
  }

  cancelInvitation(auth: AuthContext, id: string): Promise<void> {
    return this.database.withContext(dbContext(auth), async (client) => {
      const user = await this.manageable(client, auth, id, 'create');
      if (!isInvitee(user.status)) throw notInvited();
      await client.query(
        `UPDATE app_user SET status = 'disabled', invited_until = NULL, invitation_id = uuid_v7(),
           approved_by = NULL, approved_at = NULL WHERE id = $1`,
        [id],
      );
      await this.log(
        client,
        auth,
        `Cancelled the invitation of ${user.name}`,
        id,
        {},
      );
    });
  }

  setStatus(auth: AuthContext, id: string, status: 'active' | 'disabled') {
    if (id === auth.user.id) {
      throw new ApiException(
        422,
        'OWN_ACCOUNT',
        'You cannot change your own status.',
      );
    }
    return this.database.withContext(dbContext(auth), async (client) => {
      const before = await this.manageable(client, auth, id, 'deactivate');
      // Someone who never confirmed a contact comes back as invited, not as active.
      const { rows } = await client.query(
        `SELECT mobile_confirmed_at IS NOT NULL OR email_confirmed_at IS NOT NULL AS confirmed
         FROM app_user WHERE id = $1`,
        [id],
      );
      if (status === 'active' && isInvitee(before.status)) {
        throw new ApiException(
          409,
          'REQUEST_NOT_OPEN',
          'An invitation is not switched on here. The Owner approves it.',
        );
      }
      // Coming back without a confirmed contact is a new invitation, to be approved.
      const next: string =
        status === 'active' && !rows[0].confirmed ? 'pending_approval' : status;
      await client
        .query(
          `UPDATE app_user SET status = $2, invitation_id = uuid_v7(),
             invited_until = CASE WHEN $2 = 'pending_approval' THEN now() + make_interval(days => $3) END,
             invited_by = CASE WHEN $2 = 'pending_approval' THEN coalesce(invited_by, $4::uuid) ELSE invited_by END,
             approved_by = CASE WHEN $2 = 'active' THEN approved_by END,
             approved_at = CASE WHEN $2 = 'active' THEN approved_at END
           WHERE id = $1`,
          [id, next, INVITATION_DAYS, auth.user.id],
        )
        .catch(contactTaken);
      if (status === 'disabled') await this.sessions.revokeUser(client, id);
      const word = status === 'active' ? 'Enabled' : 'Disabled';
      await this.log(client, auth, `${word} user ${before.name}`, id, {
        oldValue: { status: before.status },
        newValue: { status: next },
      });
      return this.read(client, id);
    });
  }

  /** A changed invitation needs a new code and, unless an Owner changed it, a new approval. */
  private async reopen(client: ClientBase, auth: AuthContext, id: string) {
    await client
      .query(
        `UPDATE app_user SET status = $2, invitation_id = uuid_v7(),
           invited_until = now() + make_interval(days => $3),
           approved_by = $4, approved_at = CASE WHEN $4::uuid IS NOT NULL THEN now() END
         WHERE id = $1`,
        [
          id,
          auth.isOwner ? 'invited' : 'pending_approval',
          INVITATION_DAYS,
          auth.isOwner ? auth.user.id : null,
        ],
      )
      .catch(contactTaken);
  }

  private onlyOwnerLicence(
    auth: AuthContext,
    before: string | null,
    after: string | null,
  ): void {
    if (before !== after && !auth.isOwner) {
      throw new ApiException(
        403,
        'NO_PERMISSION',
        'Only the Owner can record or change a pharmacist licence number.',
        'pharmacistLicenceNo',
      );
    }
  }

  private async keepLicence(
    client: ClientBase,
    auth: AuthContext,
    userId: string,
    before: string | null,
    after: string | null,
  ): Promise<void> {
    if (before === after) return;
    await client.query(
      `INSERT INTO user_licence_history (org_id, user_id, from_licence, to_licence, changed_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [auth.orgId, userId, before, after, auth.user.id],
    );
  }

  private async read(client: ClientBase, id: string, lock = '') {
    const { rows } = await client.query(
      `SELECT ${COLUMNS} FROM app_user WHERE id = $1 ${lock}`,
      [id],
    );
    if (!rows[0]) throw notFound('The user');
    return withAssignments(
      rows[0] as UserRow,
      await this.access.assignmentsOf(client, [id]),
      await this.access.approverIds(client, [id]),
    );
  }

  /** The stores where the caller may do this to users. */
  private async managedStores(
    client: ClientBase,
    auth: AuthContext,
    action: PermissionAction,
  ): Promise<string[]> {
    const all = auth.stores.map((s) => s.id);
    if (auth.isOwner) return all;
    const own = await this.access.assignments(client, auth.user.id);
    const allowed: string[] = [];
    for (const storeId of all) {
      const rights = await this.access.rights(
        client,
        own
          .filter((a) => a.storeId === null || a.storeId === storeId)
          .map((a) => a.roleId),
      );
      if (rights.users?.includes(action)) allowed.push(storeId);
    }
    return allowed;
  }

  /**
   * The user, locked, if the caller may manage them. A person who is not the Owner
   * may only manage users of their own stores whose roles they could give.
   */
  private async manageable(
    client: ClientBase,
    auth: AuthContext,
    id: string,
    action: PermissionAction,
  ) {
    const user = await this.read(client, id, 'FOR UPDATE');
    if (auth.isOwner) return user;
    const stores = await this.managedStores(client, auth, action);
    let allowed =
      user.assignments.length > 0 &&
      user.assignments.every((a) => !!a.storeId && stores.includes(a.storeId));
    for (const assignment of allowed ? user.assignments : []) {
      const role = await this.roles.find(client, assignment.roleId);
      allowed &&= canGrant(auth, role);
    }
    if (!allowed) {
      return this.refusals.refuse(auth, 'You cannot change this user.');
    }
    return user;
  }

  /** The role, if the caller may give it in all these stores. */
  private async assignable(
    client: ClientBase,
    auth: AuthContext,
    action: PermissionAction,
    wanted: { roleId: string; storeIds: string[] },
  ): Promise<Role> {
    const stores = await this.managedStores(client, auth, action);
    if (!wanted.storeIds.every((id) => stores.includes(id))) {
      return this.refusals.refuse(auth, 'You cannot use one of these stores.');
    }
    const role = await this.roles.find(client, wanted.roleId, 'FOR SHARE');
    if (!role.isActive) {
      throw new ApiException(
        422,
        'ROLE_INACTIVE',
        'This role is not active.',
        'roleId',
      );
    }
    if (!canGrant(auth, role)) {
      return this.refusals.refuse(auth, 'You cannot give this role.');
    }
    return role;
  }

  private assign(
    client: ClientBase,
    auth: AuthContext,
    userId: string,
    roleId: string,
    storeIds: string[],
  ) {
    return this.access.replaceAssignments(client, {
      orgId: auth.orgId!,
      userId,
      roleId,
      storeIds,
      by: auth.user.id,
    });
  }

  private log(
    client: ClientBase,
    auth: AuthContext,
    action: string,
    userId: string,
    values: { oldValue?: object; newValue?: object },
  ) {
    return this.audit.write(client, {
      orgId: auth.orgId,
      userId: auth.user.id,
      eventType: 'user',
      action,
      entityType: 'app_user',
      entityId: userId,
      ...values,
    });
  }
}

function withAssignments(
  row: UserRow,
  all: UserAssignment[],
  approvers: Set<string>,
) {
  const { pinOwn, ...user } = row;
  const approves = approvers.has(user.id);
  // Only a PIN that the person chose themself counts (DEC-53).
  const hasPin = user.hasPin && pinOwn;
  return {
    ...user,
    hasPin,
    approves,
    pinWaiting: !hasPin,
    assignments: all
      .filter((a) => a.userId === user.id)
      .map(({ storeId, roleId, roleName, template }) => ({
        storeId,
        roleId,
        roleName,
        template,
      })),
  };
}

const isInvitee = (status: string) =>
  status === 'invited' || status === 'pending_approval';

/** What an approval covers: who the person is, how they sign in and what they may do. */
const invitationDetails = (user: {
  name: string;
  mobile: string;
  email: string | null;
  pharmacistLicenceNo: string | null;
  assignments: { roleId: string; storeId: string | null }[];
}) =>
  JSON.stringify([
    user.name,
    user.mobile,
    user.email?.toLowerCase(),
    user.pharmacistLicenceNo,
    user.assignments.map((a) => `${a.storeId}:${a.roleId}`).sort(),
  ]);

const noEmail = () =>
  new ApiException(
    400,
    'VALIDATION',
    'Enter an email address. The invitation code cannot be sent by SMS yet.',
    'email',
  );

const notInvited = () =>
  new ApiException(409, 'NOT_INVITED', 'This person has no open invitation.');

function needsLicence(role: Role, licence: string | null): void {
  if (canApprove(role.rights) && !licence) {
    throw new ApiException(
      422,
      'LICENCE_REQUIRED',
      'A person who can approve needs a pharmacist licence number.',
      'pharmacistLicenceNo',
    );
  }
}
