import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import { notFound, stale } from '../../../common/errors/record-errors.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { RefusalService } from '../../audit/application/refusal.service.js';
import { UserDirectoryService } from '../../user-lookup/application/user-directory.service.js';
import {
  dbContext,
  type AuthContext,
} from '../../auth/application/auth-context.js';
import type { CreateRoleDto } from '../api/dto/create-role.dto.js';
import type { UpdateRoleDto } from '../api/dto/update-role.dto.js';
import { AccessService } from './access.service.js';
import {
  canApprove,
  holdsAll,
  managesUsers,
  parseRights,
  sameRights,
  type RoleFacts,
} from './grant-policy.js';
import { nameTaken, reasonNeeded } from './role-errors.js';
import { DEFAULT_ROLES } from './default-roles.js';
import { ACTIONS, MODULES, type Rights } from './permissions.js';

export interface Role extends RoleFacts {
  id: string;
  isActive: boolean;
  userCount: number;
  rowVersion: number;
}

const ROLE_SELECT = `SELECT r.id, r.name, r.template, r.is_system AS "isSystem",
  r.is_active AS "isActive", r.change_reason AS "changeReason", r.row_version AS "rowVersion",
  (SELECT count(DISTINCT a.user_id)::int FROM user_store_role a
   WHERE a.role_id = r.id AND a.revoked_at IS NULL) AS "userCount"
  FROM role r`;

/**
 * The reason to store. A role that departs from the preset of its template
 * needs one; a custom role with no preset is compared with what it was.
 */
function reasonFor(
  template: Role['template'],
  previous: { rights: Rights; changeReason: string | null },
  rights: Rights,
  given?: string,
): string | null {
  const preset =
    template === 'custom' ? undefined : DEFAULT_ROLES[template].rights;
  const unchanged = sameRights(previous.rights, rights);
  if (preset ? sameRights(preset, rights) : unchanged && !given) {
    return preset ? null : previous.changeReason;
  }
  if (given) return given;
  if (unchanged) return previous.changeReason;
  throw reasonNeeded();
}

const MONEY_MODULES = ['payment', 'advance', 'refund'] as const;

@Injectable()
export class RolesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly refusals: RefusalService,
    private readonly users: UserDirectoryService,
  ) {}

  list(auth: AuthContext) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const { rows } = await client.query(`${ROLE_SELECT} ORDER BY r.name`);
      return rows as Omit<Role, 'rights'>[];
    });
  }

  get(auth: AuthContext, id: string) {
    return this.database.withContext(dbContext(auth), (client) =>
      this.find(client, id),
    );
  }

  /** Who changed which role, when, why, and the rights before and after. */
  history(auth: AuthContext) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const entries = await this.audit.history(client, 'role');
      const names = await this.users.namesOf(
        client,
        entries.flatMap((e) => (e.userId ? [e.userId] : [])),
      );
      const { rows } = await client.query('SELECT id, name FROM role');
      const roles = new Map(
        rows.map((r) => [r.id as string, r.name as string]),
      );
      const rightsIn = (value: Record<string, unknown> | null) =>
        value?.rights ? { rights: value.rights as Rights } : null;
      return entries.map((entry) => ({
        ...entry,
        userName: names.get(entry.userId ?? '') ?? null,
        roleName:
          (entry.newValue?.name as string | undefined) ??
          roles.get(entry.entityId ?? '') ??
          null,
        reason: (entry.newValue?.changeReason as string | undefined) ?? null,
        before: rightsIn(entry.oldValue),
        after: rightsIn(entry.newValue),
      }));
    });
  }

  /** The role with its rights. Lock it when a change depends on what is read. */
  async find(
    client: ClientBase,
    id: string,
    lock: '' | 'FOR SHARE' | 'FOR UPDATE' = '',
  ): Promise<Role> {
    const { rows } = await client.query(
      `${ROLE_SELECT} WHERE r.id = $1 ${lock && `${lock} OF r`}`,
      [id],
    );
    if (!rows[0]) throw notFound('The role');
    const rights = await this.access.rights(client, [id]);
    return { ...(rows[0] as Omit<Role, 'rights'>), rights };
  }

  create(auth: AuthContext, dto: CreateRoleDto) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const source = await this.find(client, dto.copyFromRoleId, 'FOR SHARE');
      if (source.template === 'owner') {
        return this.refusals.refuse(auth, 'The Owner role cannot be copied.');
      }
      const rights = this.merged(source.rights, dto.permissions);
      if (
        !auth.isOwner &&
        (source.template === 'admin' ||
          managesUsers(rights) ||
          canApprove(rights) ||
          !holdsAll(auth.rights, rights))
      ) {
        return this.refusals.refuse(auth, 'You cannot give these rights.');
      }
      const reason = reasonFor(source.template, source, rights, dto.reason);

      const { rows } = await client
        .query(
          `INSERT INTO role (org_id, name, template, change_reason)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [auth.orgId, dto.name, source.template, reason],
        )
        .catch(nameTaken);
      const id = rows[0].id as string;
      await this.saveRights(client, auth.orgId!, id, rights);
      const role = await this.find(client, id);
      await this.log(client, auth, `Added role ${role.name}`, role.id, {
        newValue: role,
      });
      return role;
    });
  }

  update(auth: AuthContext, id: string, dto: UpdateRoleDto) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const before = await this.find(client, id, 'FOR UPDATE');
      if (before.template === 'owner') {
        return this.refusals.refuse(auth, 'The Owner role cannot be edited.');
      }
      if (before.rowVersion !== dto.rowVersion) throw stale();
      const rights = this.merged(before.rights, dto.permissions);
      if (!auth.isOwner) {
        if (before.template === 'admin' || before.isSystem) {
          return this.refusals.refuse(auth, 'You can edit custom roles only.');
        }
        const added: Rights = {};
        for (const module of MODULES) {
          added[module] = (rights[module] ?? []).filter(
            (a) => !before.rights[module]?.includes(a),
          );
        }
        if (
          canApprove(rights) !== canApprove(before.rights) ||
          managesUsers(rights) ||
          !holdsAll(auth.rights, added)
        ) {
          return this.refusals.refuse(auth, 'You cannot give these rights.');
        }
        if (!(await this.usedOnlyInOwnStores(client, auth, id))) {
          return this.refusals.refuse(
            auth,
            'This role is also used in a store you do not manage.',
          );
        }
      }
      const reason = reasonFor(before.template, before, rights, dto.reason);

      await client
        .query('UPDATE role SET name = $2, change_reason = $3 WHERE id = $1', [
          id,
          dto.name ?? before.name,
          reason,
        ])
        .catch(nameTaken);
      await this.saveRights(client, auth.orgId!, id, rights);
      const after = await this.find(client, id);
      await this.log(client, auth, `Changed role ${after.name}`, id, {
        oldValue: before,
        newValue: after,
      });
      return after;
    });
  }

  setActive(auth: AuthContext, id: string, isActive: boolean) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const role = await this.find(client, id, 'FOR UPDATE');
      if (role.isSystem || role.template === 'owner') {
        throw new ApiException(
          422,
          'DEFAULT_ROLE',
          'A default role cannot be deactivated.',
        );
      }
      if (!isActive && role.userCount > 0) {
        throw new ApiException(422, 'ROLE_IN_USE', 'This role is in use.');
      }
      if (!auth.isOwner && !holdsAll(auth.rights, role.rights)) {
        return this.refusals.refuse(auth, 'You cannot change this role.');
      }
      await client.query('UPDATE role SET is_active = $2 WHERE id = $1', [
        id,
        isActive,
      ]);
      const word = isActive ? 'Activated' : 'Deactivated';
      await this.log(client, auth, `${word} role ${role.name}`, id, {
        oldValue: { isActive: role.isActive },
        newValue: { isActive },
      });
      return this.find(client, id);
    });
  }

  /**
   * A role is shared by every store, so a change reaches all who hold it.
   * True when the caller may edit roles in each of those stores.
   */
  private async usedOnlyInOwnStores(
    client: ClientBase,
    auth: AuthContext,
    roleId: string,
  ): Promise<boolean> {
    const own = await this.access.assignments(client, auth.user.id);
    for (const storeId of await this.access.storeIdsOfRole(client, roleId)) {
      if (!storeId) return false;
      const rights = await this.access.rights(
        client,
        own
          .filter((a) => a.storeId === null || a.storeId === storeId)
          .map((a) => a.roleId),
      );
      if (!rights.permission?.includes('edit')) return false;
    }
    return true;
  }

  /**
   * The sent list replaces the rights. A money module that was not sent keeps its
   * rights, because medwise-web does not send these yet and would remove them.
   * An empty list removes them.
   */
  private merged(current: Rights, sent?: Record<string, unknown>): Rights {
    if (!sent) return current;
    const rights = this.read(sent);
    for (const module of MONEY_MODULES) {
      if (!(module in sent) && current[module]) {
        rights[module] = current[module];
      }
    }
    return rights;
  }

  private read(input: Record<string, unknown>): Rights {
    const rights = parseRights(input);
    if (!rights) {
      throw new ApiException(
        400,
        'VALIDATION',
        'Unknown module or action.',
        'permissions',
      );
    }
    return rights;
  }

  /** Writes a row for every module, so a removed right is switched off. */
  private async saveRights(
    client: ClientBase,
    orgId: string,
    roleId: string,
    rights: Rights,
  ): Promise<void> {
    const columns = ACTIONS.map((a) => `can_${a}`);
    for (const module of MODULES) {
      await client.query(
        `INSERT INTO role_permission (org_id, role_id, module, ${columns.join(', ')})
         VALUES ($1, $2, $3, ${columns.map((_c, i) => `$${i + 4}`).join(', ')})
         ON CONFLICT (role_id, module) DO UPDATE
         SET ${columns.map((c) => `${c} = EXCLUDED.${c}`).join(', ')}`,
        [
          orgId,
          roleId,
          module,
          ...ACTIONS.map((a) => !!rights[module]?.includes(a)),
        ],
      );
    }
  }

  private log(
    client: ClientBase,
    auth: AuthContext,
    action: string,
    roleId: string,
    values: { oldValue?: object; newValue?: object },
  ) {
    return this.audit.write(client, {
      orgId: auth.orgId,
      userId: auth.user.id,
      eventType: 'role',
      action,
      entityType: 'role',
      entityId: roleId,
      ...values,
    });
  }
}
