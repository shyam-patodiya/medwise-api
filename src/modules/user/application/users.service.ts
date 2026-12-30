import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import { notFound, stale } from '../../../common/errors/record-errors.js';
import { hashSecret } from '../../../common/security/secret-hash.js';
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
import { StoreAccessService } from '../../store/application/store-access.service.js';
import { contactTaken } from './user-errors.js';
import type { CreateUserDto } from '../api/dto/create-user.dto.js';
import type { UpdateUserDto } from '../api/dto/update-user.dto.js';

interface UserRow {
  id: string;
  name: string;
  mobile: string;
  email: string | null;
  pharmacistLicenceNo: string | null;
  status: 'active' | 'disabled';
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
  status, pin_hash IS NOT NULL AS "hasPin", pin_own AS "pinOwn",
  (SELECT coalesce(json_agg(json_build_object('at', h.changed_at, 'byName', b.name,
            'from', coalesce(h.from_licence, ''), 'to', coalesce(h.to_licence, ''))
          ORDER BY h.changed_at, h.id), '[]'::json)
     FROM user_licence_history h JOIN app_user b ON b.id = h.changed_by
     WHERE h.user_id = app_user.id) AS "licenceHistory", last_sign_in_at AS "lastSignInAt",
  row_version AS "rowVersion"`;

/** Managing the people of an owner. */
@Injectable()
export class UsersService {
  constructor(
    private readonly database: DatabaseService,
    private readonly access: AccessService,
    private readonly roles: RolesService,
    private readonly stores: StoreAccessService,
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
    const pinHash = dto.pin ? await hashSecret(dto.pin) : null;
    return this.database.withContext(dbContext(auth), async (client) => {
      const role = await this.assignable(client, auth, 'create', dto);
      needsLicence(role, dto.pharmacistLicenceNo ?? null);
      this.onlyOwnerLicence(auth, null, dto.pharmacistLicenceNo ?? null);
      if (canApprove(role.rights)) {
        if (dto.pin) {
          throw new ApiException(
            422,
            'PIN_NOT_ALLOWED',
            'Nobody can choose the PIN of a pharmacist. They set it when they sign in.',
            'pin',
          );
        }
      } else if (!dto.pin) {
        throw new ApiException(400, 'VALIDATION', 'Enter a PIN.', 'pin');
      } else {
        await this.checkPinLength(client, auth, dto.pin);
      }
      const { rows } = await client
        .query(
          `INSERT INTO app_user (org_id, name, mobile, email, pharmacist_licence_no, pin_hash)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [
            auth.orgId,
            dto.name,
            dto.mobile,
            dto.email ?? null,
            dto.pharmacistLicenceNo ?? null,
            pinHash,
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

  update(auth: AuthContext, id: string, dto: UpdateUserDto) {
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

      const { rowCount } = await client
        .query(
          `UPDATE app_user SET name = $3, mobile = $4, email = $5, pharmacist_licence_no = $6
           WHERE id = $1 AND row_version = $2`,
          [
            id,
            dto.rowVersion,
            dto.name ?? before.name,
            dto.mobile ?? before.mobile,
            dto.email === undefined ? before.email : dto.email,
            licence,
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
      const after = await this.read(client, id);
      await this.log(client, auth, `Changed user ${after.name}`, id, {
        oldValue: before,
        newValue: after,
      });
      return after;
    });
  }

  async setPin(auth: AuthContext, id: string, pin: string): Promise<void> {
    const hash = await hashSecret(pin);
    await this.database.withContext(dbContext(auth), async (client) => {
      await this.checkPinLength(client, auth, pin);
      const user =
        id === auth.user.id
          ? await this.read(client, id)
          : await this.manageable(client, auth, id, 'edit');
      if (user.approves) {
        return this.refusals.refuse(
          auth,
          `Nobody can choose the PIN of ${user.name}. The Owner can reset it, and the pharmacist sets a new one.`,
        );
      }
      await client.query(
        `UPDATE app_user SET pin_hash = $2, pin_own = $3, pin_failed_count = 0, pin_locked_until = NULL
         WHERE id = $1`,
        [id, hash, id === auth.user.id],
      );
      await this.log(client, auth, `Reset the PIN of ${user.name}`, id, {});
    });
  }

  /** DEC-51: the Owner clears a pharmacist's PIN and never learns the new one. */
  async resetPin(auth: AuthContext, id: string): Promise<void> {
    await this.database.withContext(dbContext(auth), async (client) => {
      const user = await this.read(client, id, 'FOR UPDATE');
      if (!user.approves) {
        throw new ApiException(
          409,
          'NOT_A_PHARMACIST',
          'Set a new PIN for this person instead.',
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
      await client.query('UPDATE app_user SET status = $2 WHERE id = $1', [
        id,
        status,
      ]);
      if (status === 'disabled') await this.sessions.revokeUser(client, id);
      const word = status === 'active' ? 'Enabled' : 'Disabled';
      await this.log(client, auth, `${word} user ${before.name}`, id, {
        oldValue: { status: before.status },
        newValue: { status },
      });
      return this.read(client, id);
    });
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

  private async checkPinLength(
    client: ClientBase,
    auth: AuthContext,
    pin: string,
  ) {
    const length = await this.stores.pinLength(client, auth.storeId!);
    if (pin.length !== length) {
      throw new ApiException(
        400,
        'VALIDATION',
        `The PIN must be ${length} digits.`,
        'pin',
      );
    }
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
  // A PIN that someone else chose does not count for an approver (DEC-51).
  const hasPin = user.hasPin && (pinOwn || !approves);
  return {
    ...user,
    hasPin,
    approves,
    pinWaiting: approves && !hasPin,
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
