import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';
import { ACTIONS, type PermissionModule, type Rights } from './permissions.js';

export interface Assignment {
  /** null means every store of the owner. */
  storeId: string | null;
  roleId: string;
  template: string;
  roleName: string;
}

export interface UserAssignment extends Assignment {
  userId: string;
}

/** Reads who holds which role where, and what each role may do. */
@Injectable()
export class AccessService {
  async assignments(client: ClientBase, userId: string): Promise<Assignment[]> {
    const { rows } = await client.query(
      `SELECT a.store_id AS "storeId", a.role_id AS "roleId", r.template,
              r.name AS "roleName"
       FROM user_store_role a JOIN role r ON r.id = a.role_id AND r.is_active
       WHERE a.user_id = $1 AND a.revoked_at IS NULL`,
      [userId],
    );
    return rows;
  }

  async userIdsOfStore(client: ClientBase, storeId: string): Promise<string[]> {
    const { rows } = await client.query(
      `SELECT DISTINCT user_id AS "userId" FROM user_store_role
       WHERE revoked_at IS NULL AND (store_id = $1 OR store_id IS NULL)`,
      [storeId],
    );
    return rows.map((row) => row.userId as string);
  }

  /** Where the role is held now. null means every store of the owner. */
  async storeIdsOfRole(
    client: ClientBase,
    roleId: string,
  ): Promise<(string | null)[]> {
    const { rows } = await client.query(
      `SELECT DISTINCT store_id AS "storeId" FROM user_store_role
       WHERE role_id = $1 AND revoked_at IS NULL`,
      [roleId],
    );
    return rows.map((row) => row.storeId as string | null);
  }

  /** Live assignments of the users, including those of inactive roles. */
  /** Those who approve prescriptions in any store (USR-03). */
  async approverIds(
    client: ClientBase,
    userIds: string[],
  ): Promise<Set<string>> {
    const { rows } = await client.query(
      `SELECT DISTINCT a.user_id AS "userId" FROM user_store_role a
       JOIN role r ON r.id = a.role_id AND r.is_active
       JOIN role_permission p ON p.role_id = r.id AND p.module = 'compliance' AND p.can_approve
       WHERE a.user_id = ANY ($1::uuid[]) AND a.revoked_at IS NULL`,
      [userIds],
    );
    return new Set(rows.map((row) => row.userId as string));
  }

  async assignmentsOf(
    client: ClientBase,
    userIds: string[],
  ): Promise<UserAssignment[]> {
    const { rows } = await client.query(
      `SELECT a.user_id AS "userId", a.store_id AS "storeId", a.role_id AS "roleId",
              r.name AS "roleName", r.template
       FROM user_store_role a JOIN role r ON r.id = a.role_id
       WHERE a.user_id = ANY ($1::uuid[]) AND a.revoked_at IS NULL
       ORDER BY r.name, a.store_id`,
      [userIds],
    );
    return rows;
  }

  /** Ends the old rows and adds new ones, so the history stays. */
  async replaceAssignments(
    client: ClientBase,
    change: {
      orgId: string;
      userId: string;
      roleId: string;
      storeIds: string[];
      by: string;
    },
  ): Promise<void> {
    await client.query(
      'UPDATE user_store_role SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [change.userId],
    );
    await client.query(
      `INSERT INTO user_store_role (org_id, user_id, store_id, role_id, created_by)
       SELECT $1, $2, unnest($3::uuid[]), $4, $5`,
      [change.orgId, change.userId, change.storeIds, change.roleId, change.by],
    );
  }

  /** The rights of all the given roles together. */
  async rights(client: ClientBase, roleIds: string[]): Promise<Rights> {
    const { rows } = await client.query(
      `SELECT module, ${ACTIONS.map((a) => `bool_or(can_${a}) AS "${a}"`).join(', ')}
       FROM role_permission WHERE role_id = ANY ($1::uuid[]) GROUP BY module`,
      [roleIds],
    );
    const rights: Rights = {};
    for (const row of rows) {
      const allowed = ACTIONS.filter((action) => row[action]);
      if (allowed.length) rights[row.module as PermissionModule] = allowed;
    }
    return rights;
  }
}
