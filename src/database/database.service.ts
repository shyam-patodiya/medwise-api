import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';

export const PG_POOL = Symbol('PG_POOL');
/** Connects as the sign-in role, which works before the owner is known. */
export const AUTH_POOL = Symbol('AUTH_POOL');

/** Who is asking. Always taken from the signed-in session, never from the request. */
export interface DbContext {
  orgId: string;
  userId: string;
  storeIds: string[];
}

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(AUTH_POOL) private readonly authPool: Pool,
  ) {
    // Without a listener, a dropped idle connection would stop the whole app.
    for (const each of [pool, authPool]) {
      each.on('error', (error) =>
        this.logger.error(`Idle database connection failed: ${error.message}`),
      );
    }
  }

  /**
   * Runs work in one transaction, limited to one owner and the given stores by
   * row-level security. Any error rolls everything back.
   */
  async withContext<T>(
    context: DbContext,
    work: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    return this.transaction(this.pool, async (client) => {
      // "true" keeps the values inside this transaction, so a pooled connection cannot leak them.
      await client.query(
        `SELECT set_config('app.org_id', $1, true),
                set_config('app.user_id', $2, true),
                set_config('app.store_ids', $3, true)`,
        [context.orgId, context.userId, `{${context.storeIds.join(',')}}`],
      );
      return work(client);
    });
  }

  /** One transaction as the sign-in role: users, codes, sessions and audit entries only. */
  withAuth<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    return this.transaction(this.authPool, work);
  }

  private async transaction<T>(
    pool: Pool,
    work: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await pool.connect();
    let broken = false;
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {
        broken = true;
      });
      throw error;
    } finally {
      client.release(broken);
    }
  }

  async isReachable(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      await this.authPool.query('SELECT 1');
      return true;
    } catch (error) {
      const reason = error as NodeJS.ErrnoException;
      this.logger.warn(`Database not reachable: ${reason.code ?? reason.name}`);
      return false;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all([this.pool.end(), this.authPool.end()]);
  }
}
