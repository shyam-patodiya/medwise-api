import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import {
  hashSecret,
  verifySecret,
} from '../../../common/security/secret-hash.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { AccessService } from '../../role/application/access.service.js';
import {
  UserSignInService,
  type SignInUser,
} from '../../user/application/user-sign-in.service.js';
import { dbContext, type AuthContext } from './auth-context.js';
import { OtpSender } from './otp-sender.js';
import { SessionService } from './session.service.js';

export const CODE_MINUTES = 5;
export const CODE_ATTEMPTS = 3;
export const RESEND_SECONDS = 30;
/** After this many codes, each further one waits for the lock time. */
export const CODES_PER_WINDOW = 4;
export const CODE_WINDOW_MINUTES = 30;

interface Destination {
  mobile?: string;
  email?: string;
}

const destinationOf = ({ mobile, email }: Destination) =>
  email
    ? { channel: 'email' as const, to: email.toLowerCase() }
    : { channel: 'sms' as const, to: mobile! };

const wrongCode = () =>
  new ApiException(
    422,
    'WRONG_CODE',
    'The code is wrong or has expired.',
    'code',
  );

const tooMany = (code: string, message: string, waitSec: number) =>
  new ApiException(429, code, message, null, Math.max(1, Math.ceil(waitSec)));

const locked = (waitSec: number) =>
  tooMany('LOCKED', 'Too many wrong codes. Try after 5 minutes.', waitSec);

@Injectable()
export class SignInService {
  constructor(
    private readonly database: DatabaseService,
    private readonly users: UserSignInService,
    private readonly access: AccessService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly sender: OtpSender,
  ) {}

  /** Answers the same for a known and an unknown person, so accounts cannot be probed. */
  async requestCode(input: Destination) {
    const { channel, to } = destinationOf(input);
    this.sender.assertConfigured(channel);
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const codeHash = await hashSecret(code);

    const known = await this.database.withAuth(async (client) => {
      // One request at a time for each destination, so the limits hold.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [to]);
      await this.checkSendLimits(client, to);
      await client.query(
        `UPDATE otp_code SET consumed_at = now()
         WHERE destination = $1 AND consumed_at IS NULL`,
        [to],
      );
      await client.query(
        `INSERT INTO otp_code (channel, destination, code_hash, expires_at)
         VALUES ($1, $2, $3, now() + make_interval(mins => $4))`,
        [channel, to, codeHash, CODE_MINUTES],
      );
      const user = await this.findUser(client, input);
      return user?.status === 'active';
    });
    // Not awaited: a slow or failing mail server must not show who is registered.
    if (known) void this.sender.send(channel, to, code);
    return { resendAfterSeconds: RESEND_SECONDS };
  }

  async verify(input: Destination & { code: string }, ipAddress?: string) {
    const { to } = destinationOf(input);
    // The try is counted and committed before the code is checked.
    const attempt = await this.database.withAuth(async (client) => {
      const { rows } = await client.query(
        `UPDATE otp_code SET
           attempts = attempts + 1,
           expires_at = CASE WHEN attempts + 1 >= $2
                             THEN now() + make_interval(mins => $3) ELSE expires_at END
         WHERE id = (SELECT id FROM otp_code WHERE destination = $1
                     ORDER BY created_at DESC LIMIT 1)
           AND attempts < $2 AND consumed_at IS NULL AND expires_at > now()
         RETURNING id, code_hash AS "codeHash", attempts`,
        [to, CODE_ATTEMPTS, CODE_MINUTES],
      );
      return rows[0] as
        { id: string; codeHash: string; attempts: number } | undefined;
    });
    const right =
      !!attempt && (await verifySecret(input.code, attempt.codeHash));

    const user = await this.database.withAuth((client) =>
      this.findUser(client, input),
    );
    if (!right || user?.status !== 'active') {
      await this.log(user, `Sign-in with a code failed for ${to}`, ipAddress);
      if (attempt?.attempts === CODE_ATTEMPTS) {
        await this.log(user, `Locked ${to} for 5 minutes`, ipAddress);
        throw locked(CODE_MINUTES * 60);
      }
      throw attempt ? wrongCode() : await this.whyNoTry(to);
    }

    const stores = (await this.sessions.load(user, null)).context.stores;
    const storeId = stores.length === 1 ? stores[0].id : null;
    const loaded = await this.sessions.load(user, storeId);
    if (
      user.orgId &&
      (loaded.suspended ||
        // An Owner with no store signs in to add the first one.
        (stores.length === 0 && !loaded.context.isOwner))
    ) {
      await this.log(user, 'Sign-in refused: no active store', ipAddress);
      throw new ApiException(
        403,
        'NO_ACTIVE_STORE',
        'You have no active store.',
      );
    }

    const session = await this.database.withAuth(async (client) => {
      const used = await client.query(
        'UPDATE otp_code SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL',
        [attempt.id],
      );
      if (used.rowCount !== 1) throw wrongCode();
      await this.users.markSignedIn(client, user.id);
      await this.audit.write(client, {
        orgId: user.orgId,
        userId: user.id,
        eventType: 'signin',
        action: 'Signed in with a code',
        ipAddress,
      });
      return this.sessions.create(client, user, storeId, true);
    });
    return {
      token: session.token,
      ...this.sessions.describe({ ...loaded.context, sessionId: session.id }),
    };
  }

  /** Why the last code takes no further try. The same for a known and an unknown person. */
  private async whyNoTry(to: string): Promise<ApiException> {
    const { rows } = await this.database.withAuth((client) =>
      client.query(
        `SELECT attempts, consumed_at IS NOT NULL AS used,
                extract(epoch FROM expires_at - now())::float8 AS left
         FROM otp_code WHERE destination = $1 ORDER BY created_at DESC LIMIT 1`,
        [to],
      ),
    );
    const last = rows[0];
    if (!last || last.used) return wrongCode();
    if (last.left <= 0) {
      return new ApiException(
        422,
        'CODE_EXPIRED',
        'The code has expired. Ask for a new one.',
        'code',
      );
    }
    return last.attempts >= CODE_ATTEMPTS ? locked(last.left) : wrongCode();
  }

  /** People of the chosen store who have a PIN. */
  async counterUsers(auth: AuthContext) {
    if (!auth.orgId || !auth.storeId) {
      throw new ApiException(403, 'STORE_NOT_CHOSEN', 'Choose a store first.');
    }
    const storeId = auth.storeId;
    return this.database.withContext(
      { orgId: auth.orgId, userId: auth.user.id, storeIds: [storeId] },
      async (client) => {
        const ids = await this.access.userIdsOfStore(client, storeId);
        const people = await this.users.withPin(client, ids);
        const approvers = await this.access.approverIds(client, ids);
        // A pharmacist is listed only with a PIN nobody else chose (DEC-51).
        return people
          .filter((p) => p.pinOwn || !approvers.has(p.id))
          .map(({ id, name }) => ({ id, name }));
      },
    );
  }

  /** USR-03: the first PIN of a pharmacist, or the one after a reset. */
  async setOwnPin(auth: AuthContext, pin: string, ipAddress?: string) {
    if (!auth.storeId) {
      throw new ApiException(403, 'STORE_NOT_CHOSEN', 'Choose a store first.');
    }
    if (!auth.user.mustSetPin) {
      throw new ApiException(
        409,
        'PIN_ALREADY_SET',
        'Your PIN is already set. The Owner can reset it.',
      );
    }
    if (!auth.byCode) {
      throw new ApiException(
        403,
        'CODE_SIGN_IN_NEEDED',
        'Sign out and sign in again with a code, then set your PIN.',
      );
    }
    const length = auth.settings!.pinLength;
    if (pin.length !== length) {
      throw new ApiException(
        400,
        'VALIDATION',
        `The PIN must be ${length} digits.`,
        'pin',
      );
    }
    const hash = await hashSecret(pin);
    await this.database.withContext(dbContext(auth), async (client) => {
      await this.users.setOwnPin(client, auth.user.id, hash);
      await this.audit.write(client, {
        orgId: auth.orgId,
        storeId: auth.storeId,
        userId: auth.user.id,
        eventType: 'user',
        action: 'Pharmacist set an own PIN',
        ipAddress,
      });
    });
    const user = await this.database.withAuth((client) =>
      this.users.findById(client, auth.user.id),
    );
    const { context } = await this.sessions.load(user!, auth.storeId);
    return this.sessions.describe({ ...context, sessionId: auth.sessionId });
  }

  async switchUser(
    auth: AuthContext,
    input: { userId: string; pin: string },
    ipAddress?: string,
  ) {
    const listed = await this.counterUsers(auth);
    if (!listed.some((person) => person.id === input.userId)) {
      await this.sessions.recordBlocked(
        auth,
        'Refused a PIN switch',
        ipAddress,
      );
      throw new ApiException(
        403,
        'USER_NOT_ALLOWED',
        'This person cannot use this counter.',
        'userId',
      );
    }
    const { user, allowed } = await this.database.withAuth(async (client) => ({
      allowed: await this.users.startPinAttempt(client, input.userId),
      user: (await this.users.findById(client, input.userId))!,
    }));
    if (!allowed) {
      throw tooMany(
        'PIN_LOCKED',
        'Too many wrong PINs. Try after 5 minutes.',
        user.pinLockedForSec,
      );
    }
    if (!(await verifySecret(input.pin, user.pinHash))) {
      await this.log(user, 'PIN switch failed', ipAddress, auth.storeId);
      // Read again: this try may have been the one that locked the PIN.
      const after = await this.database.withAuth((client) =>
        this.users.findById(client, user.id),
      );
      if (after?.pinLocked) {
        await this.log(
          user,
          'PIN locked for 5 minutes',
          ipAddress,
          auth.storeId,
        );
      }
      throw new ApiException(422, 'PIN_WRONG', 'The PIN is wrong.', 'pin');
    }

    const loaded = await this.sessions.load(user, auth.storeId);
    const session = await this.database.withAuth(async (client) => {
      await this.users.clearPinAttempts(client, user.id);
      await this.users.markSignedIn(client, user.id);
      await this.sessions.revokeIn(client, auth.sessionId);
      await this.audit.write(client, {
        orgId: user.orgId,
        storeId: auth.storeId,
        userId: user.id,
        eventType: 'signin',
        action: 'Switched in with a PIN',
        ipAddress,
      });
      return this.sessions.create(client, user, auth.storeId);
    });
    return {
      token: session.token,
      ...this.sessions.describe({ ...loaded.context, sessionId: session.id }),
    };
  }

  private async checkSendLimits(client: PoolClient, to: string): Promise<void> {
    const { rows } = await client.query(
      `SELECT count(*)::int AS sent,
              extract(epoch FROM now() - max(created_at))::float8 AS "sinceLast",
              extract(epoch FROM max(expires_at) FILTER (WHERE attempts >= $2) - now())::float8 AS "lockedFor"
       FROM otp_code
       WHERE destination = $1 AND created_at > now() - make_interval(mins => $3)`,
      [to, CODE_ATTEMPTS, CODE_WINDOW_MINUTES],
    );
    const { sent, sinceLast, lockedFor } = rows[0];
    if (lockedFor > 0) throw locked(lockedFor);
    if (sent >= CODES_PER_WINDOW && sinceLast < CODE_MINUTES * 60) {
      throw tooMany(
        'TOO_MANY_CODES',
        'Too many codes. Try again later.',
        CODE_MINUTES * 60 - sinceLast,
      );
    }
    if (sinceLast !== null && sinceLast < RESEND_SECONDS) {
      throw tooMany(
        'CODE_TOO_SOON',
        'Wait 30 seconds before asking again.',
        RESEND_SECONDS - sinceLast,
      );
    }
  }

  private findUser(
    client: PoolClient,
    { mobile, email }: Destination,
  ): Promise<SignInUser | null> {
    return email
      ? this.users.findByEmail(client, email)
      : this.users.findByMobile(client, mobile!);
  }

  private async log(
    user: SignInUser | null,
    action: string,
    ipAddress?: string,
    storeId?: string | null,
  ): Promise<void> {
    await this.database.withAuth((client) =>
      this.audit.write(client, {
        storeId,
        orgId: user?.orgId,
        userId: user?.id,
        eventType: 'signin',
        action,
        ipAddress,
      }),
    );
  }
}
