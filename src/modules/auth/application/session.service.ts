import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import { hashToken } from '../../../common/security/secret-hash.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { AccessService } from '../../role/application/access.service.js';
import {
  DEFAULT_IDLE_MINUTES,
  StoreAccessService,
} from '../../store/application/store-access.service.js';
import {
  UserSignInService,
  type SignInUser,
} from '../../user/application/user-sign-in.service.js';
import type { AuthContext } from './auth-context.js';

interface SessionRow {
  byCode: boolean;
  id: string;
  userId: string;
  storeId: string | null;
  idleSeconds: number;
  locked: boolean;
}

const ended = () =>
  new ApiException(401, 'SESSION_ENDED', 'Sign in again to continue.');

@Injectable()
export class SessionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly users: UserSignInService,
    private readonly access: AccessService,
    private readonly stores: StoreAccessService,
    private readonly audit: AuditService,
  ) {}

  /** Creates a session in the given transaction. Only the hash of the token is stored. */
  async create(
    client: PoolClient,
    user: SignInUser,
    storeId: string | null,
    byCode = false,
  ): Promise<{ id: string; token: string }> {
    const token = randomBytes(32).toString('base64url');
    const { rows } = await client.query(
      `INSERT INTO user_session (org_id, user_id, store_id, token_hash, by_code)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [user.orgId, user.id, storeId, hashToken(token), byCode],
    );
    return { id: rows[0].id as string, token };
  }

  /** Ends the session when it was idle too long, the user is disabled or the store is suspended. */
  async resolve(token: string, ipAddress?: string): Promise<AuthContext> {
    const found = await this.database.withAuth(async (client) => {
      const { rows } = await client.query(
        `SELECT id, user_id AS "userId", store_id AS "storeId",
                locked_at IS NOT NULL AS locked, by_code AS "byCode",
                extract(epoch FROM now() - last_seen_at)::float8 AS "idleSeconds"
         FROM user_session WHERE token_hash = $1 AND revoked_at IS NULL`,
        [hashToken(token)],
      );
      const session = rows[0] as SessionRow | undefined;
      if (!session) return null;
      const user = await this.users.findById(client, session.userId);
      return user && { session, user };
    });
    if (!found) throw ended();
    const { session, user } = found;
    if (user.status !== 'active') return this.end(session.id, ended());

    const loaded = await this.load(user, session.storeId);
    if (session.idleSeconds > loaded.idleMinutes * 60) {
      return this.end(session.id, ended());
    }
    if (loaded.suspended) {
      await this.recordBlocked(
        { ...loaded.context, sessionId: session.id },
        'Store is suspended or no longer assigned',
        ipAddress,
      );
      return this.end(
        session.id,
        new ApiException(
          403,
          'STORE_SUSPENDED',
          'You can no longer use this store.',
        ),
      );
    }
    await this.database.withAuth((client) =>
      client.query(
        'UPDATE user_session SET last_seen_at = now() WHERE id = $1',
        [session.id],
      ),
    );
    return {
      ...loaded.context,
      sessionId: session.id,
      locked: session.locked,
      byCode: session.byCode,
    };
  }

  /** What the person may see and do, with the given store chosen. */
  async load(
    user: SignInUser,
    storeId: string | null,
  ): Promise<{
    context: Omit<AuthContext, 'sessionId'>;
    idleMinutes: number;
    suspended: boolean;
  }> {
    const context: Omit<AuthContext, 'sessionId'> = {
      user: {
        id: user.id,
        name: user.name,
        mobile: user.mobile,
        isPlatform: user.isPlatform,
      },
      orgId: user.orgId,
      storeId: null,
      stores: [],
      isOwner: false,
      rights: {},
      labels: {},
      organisationName: '',
      locked: false,
      byCode: false,
    };
    if (!user.orgId) {
      return { context, idleMinutes: DEFAULT_IDLE_MINUTES, suspended: false };
    }

    const base = { orgId: user.orgId, userId: user.id, storeIds: [] };
    const assigned = await this.database.withContext(base, async (client) => {
      const assignments = await this.access.assignments(client, user.id);
      const everyStore = assignments.some((a) => a.storeId === null);
      const stores = await this.stores.activeStores(
        client,
        everyStore ? null : assignments.map((a) => a.storeId!),
      );
      return {
        assignments,
        stores,
        organisation: await this.stores.organisation(client),
      };
    });

    const chosen = assigned.stores.find((s) => s.id === storeId)?.id ?? null;
    const storeIds = assigned.stores.map((s) => s.id);
    let idleMinutes = DEFAULT_IDLE_MINUTES;
    await this.database.withContext({ ...base, storeIds }, async (client) => {
      const roleIds = assigned.assignments
        .filter((a) => a.storeId === null || a.storeId === chosen)
        .map((a) => a.roleId);
      context.rights = await this.access.rights(client, roleIds);
      const approvers = await this.access.approverIds(client, [user.id]);
      if (approvers.has(user.id) && !(user.pinHash && user.pinOwn)) {
        context.user.mustSetPin = true;
      }
      context.labels = await this.stores.labels(client);
      if (chosen) {
        idleMinutes = await this.stores.idleMinutes(client, chosen);
        context.settings = {
          pinLength: await this.stores.pinLength(client, chosen),
          idleTimeoutSec: idleMinutes * 60,
        };
      }
    });

    context.isOwner = assigned.assignments.some((a) => a.template === 'owner');
    context.storeId = chosen;
    context.organisationName = assigned.organisation.name;
    context.stores = assigned.stores.map((store) => ({
      ...store,
      roleName: assigned.assignments
        .filter((a) => a.storeId === null || a.storeId === store.id)
        .map((a) => a.roleName)
        .join(', '),
    }));
    return {
      context,
      idleMinutes,
      suspended:
        !assigned.organisation.active || (storeId !== null && chosen === null),
    };
  }

  describe(auth: AuthContext) {
    const {
      sessionId: _sessionId,
      orgId: _orgId,
      byCode: _byCode,
      ...shown
    } = auth;
    return shown;
  }

  /** Locks the counter. Only a PIN switch or a new sign-in gets past it. */
  async lock(auth: AuthContext, storeId?: string, ipAddress?: string) {
    if (!auth.storeId) {
      throw new ApiException(403, 'STORE_NOT_CHOSEN', 'Choose a store first.');
    }
    if (storeId && storeId !== auth.storeId) {
      throw new ApiException(
        409,
        'STORE_MISMATCH',
        'The server is working in a different store.',
        'storeId',
      );
    }
    await this.database.withAuth(async (client) => {
      await client.query(
        'UPDATE user_session SET locked_at = now() WHERE id = $1',
        [auth.sessionId],
      );
      await this.audit.write(client, {
        orgId: auth.orgId,
        storeId: auth.storeId,
        userId: auth.user.id,
        eventType: 'signin',
        action: 'Locked the counter',
        ipAddress,
      });
    });
  }

  async chooseStore(auth: AuthContext, storeId: string, ipAddress?: string) {
    if (!auth.stores.some((store) => store.id === storeId)) {
      await this.recordBlocked(auth, 'Refused a store', ipAddress);
      throw new ApiException(
        403,
        'STORE_NOT_ALLOWED',
        'You cannot use this store.',
        'storeId',
      );
    }
    const user = await this.database.withAuth(async (client) => {
      await client.query(
        'UPDATE user_session SET store_id = $2 WHERE id = $1',
        [auth.sessionId, storeId],
      );
      return this.users.findById(client, auth.user.id);
    });
    const { context } = await this.load(user!, storeId);
    return this.describe({ ...context, sessionId: auth.sessionId });
  }

  async revoke(sessionId: string): Promise<void> {
    await this.database.withAuth((client) => this.revokeIn(client, sessionId));
  }

  async revokeIn(client: PoolClient, sessionId: string): Promise<void> {
    await client.query(
      'UPDATE user_session SET revoked_at = now() WHERE id = $1',
      [sessionId],
    );
  }

  /** In its own transaction, so it survives the rollback of the refused work. */
  async recordBlocked(
    auth: AuthContext,
    action: string,
    ipAddress?: string,
  ): Promise<void> {
    await this.database.withAuth((client) =>
      this.audit.write(client, {
        orgId: auth.orgId,
        storeId: auth.storeId,
        userId: auth.user.id,
        eventType: 'blocked',
        action,
        ipAddress,
      }),
    );
  }

  private async end(sessionId: string, error: ApiException): Promise<never> {
    await this.revoke(sessionId);
    throw error;
  }
}
