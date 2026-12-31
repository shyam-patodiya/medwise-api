import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { maskContact } from '../../../common/security/mask.js';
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
import {
  CODE_ATTEMPTS,
  CodesService,
  RESEND_SECONDS,
} from './codes.service.js';
import { confirmedContact } from './contacts.js';
import { SessionService } from './session.service.js';

interface Destination {
  mobile?: string;
  email?: string;
}

const destinationOf = ({ mobile, email }: Destination) =>
  email
    ? { type: 'email' as const, to: email.toLowerCase() }
    : { type: 'mobile' as const, to: mobile! };

const tooMany = (code: string, message: string, waitSec: number) =>
  new ApiException(429, code, message, null, Math.max(1, Math.ceil(waitSec)));

/** A code opens an account only through a contact the person has confirmed (DEC-54). */
const maySignIn = (user: SignInUser | null, type: 'mobile' | 'email') =>
  user?.status === 'active' && !!confirmedContact(user, type);

@Injectable()
export class SignInService {
  constructor(
    private readonly database: DatabaseService,
    private readonly users: UserSignInService,
    private readonly access: AccessService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly codes: CodesService,
  ) {}

  /** Answers the same for a known and an unknown person, so accounts cannot be probed. */
  async requestCode(input: Destination) {
    const { type, to } = destinationOf(input);
    await this.codes.send({ purpose: 'signin', to }, type, async (client) =>
      maySignIn(await this.findUser(client, input), type),
    );
    return { resendAfterSeconds: RESEND_SECONDS };
  }

  async verify(input: Destination & { code: string }, ipAddress?: string) {
    const { type, to } = destinationOf(input);
    const target = { purpose: 'signin' as const, to };
    const attempt = await this.codes.attempt(target);
    const right = await this.codes.matches(input.code, attempt);

    const user = await this.database.withAuth((client) =>
      this.findUser(client, input),
    );
    if (!right || !user || !maySignIn(user, type)) {
      await this.log(
        user,
        `Sign-in with a code failed for ${maskContact(to)}`,
        ipAddress,
      );
      if (attempt?.attempts === CODE_ATTEMPTS) {
        await this.log(
          user,
          `Locked ${maskContact(to)} for 5 minutes`,
          ipAddress,
        );
      }
      throw await this.codes.refusal(target, attempt);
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
      await this.codes.consume(client, attempt!.id);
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
        // Only a PIN that the person chose themself counts (DEC-53).
        return people
          .filter((p) => p.pinOwn)
          .map(({ id, name }) => ({ id, name }));
      },
    );
  }

  /** DEC-53 (5): everyone sets their own first PIN, and the one after a reset. */
  async setOwnPin(auth: AuthContext, pin: string, ipAddress?: string) {
    if (!auth.storeId) {
      throw new ApiException(403, 'STORE_NOT_CHOSEN', 'Choose a store first.');
    }
    if (!auth.user.mustSetPin) {
      throw new ApiException(
        409,
        'PIN_ALREADY_SET',
        'Your PIN is already set. Change it with your present PIN.',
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
        action: 'Set an own PIN',
        ipAddress,
      });
    });
    const user = await this.database.withAuth((client) =>
      this.users.findById(client, auth.user.id),
    );
    const { context } = await this.sessions.load(user!, auth.storeId);
    return this.sessions.describe({ ...context, sessionId: auth.sessionId });
  }

  /** A change of my own PIN, proved by the present one. */
  async changeOwnPin(
    auth: AuthContext,
    input: { currentPin: string; pin: string },
    ipAddress?: string,
  ) {
    if (!auth.storeId) {
      throw new ApiException(403, 'STORE_NOT_CHOSEN', 'Choose a store first.');
    }
    const length = auth.settings!.pinLength;
    if (input.pin.length !== length) {
      throw new ApiException(
        400,
        'VALIDATION',
        `The PIN must be ${length} digits.`,
        'pin',
      );
    }
    const { user, allowed } = await this.database.withAuth(async (client) => ({
      allowed: await this.users.startPinAttempt(client, auth.user.id),
      user: (await this.users.findById(client, auth.user.id))!,
    }));
    if (!allowed) {
      throw tooMany(
        'PIN_LOCKED',
        'Too many wrong PINs. Try after 5 minutes.',
        user.pinLockedForSec,
      );
    }
    if (!user.pinOwn || !(await verifySecret(input.currentPin, user.pinHash))) {
      await this.log(user, 'PIN change failed', ipAddress, auth.storeId);
      throw new ApiException(
        422,
        'PIN_WRONG',
        'The PIN is wrong.',
        'currentPin',
      );
    }
    const hash = await hashSecret(input.pin);
    await this.database.withContext(dbContext(auth), async (client) => {
      await this.users.setOwnPin(client, user.id, hash);
      await this.audit.write(client, {
        orgId: auth.orgId,
        storeId: auth.storeId,
        userId: user.id,
        eventType: 'user',
        action: 'Changed the own PIN',
        ipAddress,
      });
    });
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
    if (!user.pinOwn || !(await verifySecret(input.pin, user.pinHash))) {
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
