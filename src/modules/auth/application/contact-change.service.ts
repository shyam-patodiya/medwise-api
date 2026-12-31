import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import { maskContact } from '../../../common/security/mask.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { contactTaken } from '../../user/application/user-errors.js';
import {
  UserSignInService,
  type SignInUser,
} from '../../user/application/user-sign-in.service.js';
import type { StartContactChangeDto } from '../api/dto/account.dto.js';
import { AccountCompletionService } from './account-completion.service.js';
import { ACCOUNT_POLICY } from './account-policy.js';
import type { AuthContext } from './auth-context.js';
import { CodesService, type ContactType } from './codes.service.js';
import { confirmedContact, normalise } from './contacts.js';

interface ChangeRow {
  id: string;
  type: ContactType;
  newValue: string;
  currentType: ContactType;
  currentConfirmed: boolean;
}

/** A person changes their own sign-in contact (DEC-53 (3)). No call takes a user id. */
@Injectable()
export class ContactChangeService {
  constructor(
    private readonly database: DatabaseService,
    private readonly users: UserSignInService,
    private readonly codes: CodesService,
    private readonly completion: AccountCompletionService,
    private readonly audit: AuditService,
  ) {}

  async contacts(auth: AuthContext) {
    const user = await this.own(auth);
    return (['mobile', 'email'] as const)
      .map((type) => ({
        type,
        value: type === 'email' ? user.email : user.mobile,
        confirmed: !!confirmedContact(user, type),
      }))
      .filter((c) => !!c.value)
      .map(({ type, value, confirmed }) => ({
        type,
        masked: maskContact(value!),
        confirmed,
      }));
  }

  async start(auth: AuthContext, dto: StartContactChangeDto, ip?: string) {
    await this.needsOwnCode(auth);
    const user = await this.own(auth);
    const current = confirmedContact(user, dto.currentType);
    if (!current) {
      throw new ApiException(
        422,
        'CONTACT_NOT_CONFIRMED',
        'Choose a contact that you have confirmed.',
        'currentType',
      );
    }
    const value = normalise(dto.type, dto.value);
    if (value === confirmedContact(user, dto.type)) {
      throw new ApiException(
        400,
        'VALIDATION',
        'This is your contact already.',
        'value',
      );
    }
    const id = await this.database.withAuth(async (client) => {
      await client.query(
        `UPDATE account_request SET cancelled_at = now()
         WHERE user_id = $1 AND kind = 'change' AND completed_at IS NULL AND cancelled_at IS NULL`,
        [user.id],
      );
      const { rows } = await client.query(
        `INSERT INTO account_request (org_id, user_id, kind, contact_type, new_value, current_type, started_by, expires_at)
         VALUES ($1, $2, 'change', $3, $4, $5, $2, now() + make_interval(mins => $6)) RETURNING id`,
        [
          user.orgId,
          user.id,
          dto.type,
          value,
          dto.currentType,
          ACCOUNT_POLICY.changeMinutes,
        ],
      );
      await this.log(
        client,
        user,
        `Asked to change the sign-in ${dto.type} to ${maskContact(value)}`,
        ip,
      );
      return rows[0].id as string;
    });
    await this.codes.send(
      { purpose: 'change', requestId: id, to: current },
      dto.currentType,
    );
    return { requestId: id, sentTo: maskContact(current) };
  }

  async verifyCurrent(auth: AuthContext, id: string, code: string) {
    await this.needsOwnCode(auth);
    const user = await this.own(auth);
    const change = await this.open(user.id, id);
    if (change.currentConfirmed) throw this.gone();
    const current = confirmedContact(user, change.currentType);
    if (!current) throw this.gone();
    const codeId = await this.codes.check(
      { purpose: 'change', requestId: id, to: current },
      code,
    );
    await this.database.withAuth(async (client) => {
      await this.codes.consume(client, codeId);
      await client.query(
        'UPDATE account_request SET current_confirmed_at = now() WHERE id = $1',
        [id],
      );
    });
    await this.codes.send(
      { purpose: 'change', requestId: id, to: change.newValue },
      change.type,
    );
    return { sentTo: maskContact(change.newValue) };
  }

  async verifyNew(auth: AuthContext, id: string, code: string, ip?: string) {
    await this.needsOwnCode(auth);
    const user = await this.own(auth);
    const change = await this.open(user.id, id);
    if (!change.currentConfirmed) throw this.gone();
    const codeId = await this.codes.check(
      { purpose: 'change', requestId: id, to: change.newValue },
      code,
    );
    await this.database
      .withAuth(async (client) => {
        await this.codes.consume(client, codeId);
        const done = await client.query(
          `UPDATE account_request SET completed_at = now()
           WHERE id = $1 AND completed_at IS NULL AND cancelled_at IS NULL`,
          [id],
        );
        if (done.rowCount !== 1) throw this.gone();
        await this.users.setContact(
          client,
          user.id,
          change.type,
          change.newValue,
        );
        await this.completion.endAccess(client, user, change.newValue);
        const old = change.type === 'email' ? user.email : user.mobile;
        await this.log(
          client,
          user,
          `Changed the sign-in ${change.type} from ${old ? maskContact(old) : 'none'} to ${maskContact(change.newValue)}`,
          ip,
        );
      })
      .catch(contactTaken);
    this.completion.tellPreviousContacts(
      user,
      `Your Medwise sign-in ${change.type} was changed. If you did not do this, tell your pharmacy Owner.`,
    );
  }

  async cancel(auth: AuthContext, id: string): Promise<void> {
    await this.open(auth.user.id, id);
    await this.database.withAuth((client) =>
      client.query(
        'UPDATE account_request SET cancelled_at = now() WHERE id = $1',
        [id],
      ),
    );
  }

  /** A PIN switch at a shared counter is not enough to move an account. */
  private async needsOwnCode(auth: AuthContext): Promise<void> {
    if (auth.byCode) return;
    await this.database.withAuth((client) =>
      this.audit.write(client, {
        orgId: auth.orgId,
        storeId: auth.storeId,
        userId: auth.user.id,
        eventType: 'blocked',
        action: 'Refused a contact change without a sign-in with a code',
      }),
    );
    throw new ApiException(
      403,
      'CODE_SIGN_IN_NEEDED',
      'Sign out and sign in again with a code.',
    );
  }

  private async own(auth: AuthContext): Promise<SignInUser> {
    const user = await this.database.withAuth((client) =>
      this.users.findById(client, auth.user.id),
    );
    return user!;
  }

  private async open(userId: string, id: string): Promise<ChangeRow> {
    const { rows } = await this.database.withAuth((client) =>
      client.query(
        `SELECT id, contact_type AS type, new_value AS "newValue", current_type AS "currentType",
                current_confirmed_at IS NOT NULL AS "currentConfirmed"
         FROM account_request
         WHERE id = $1 AND user_id = $2 AND kind = 'change' AND completed_at IS NULL
           AND cancelled_at IS NULL AND expires_at > now()`,
        [id, userId],
      ),
    );
    if (!rows[0]) throw this.gone();
    return rows[0] as ChangeRow;
  }

  private gone() {
    return new ApiException(
      409,
      'REQUEST_NOT_OPEN',
      'This request is finished or no longer open. Start again.',
    );
  }

  private log(
    client: PoolClient,
    user: SignInUser,
    action: string,
    ipAddress?: string,
  ) {
    return this.audit.write(client, {
      orgId: user.orgId,
      userId: user.id,
      eventType: 'user',
      action,
      entityType: 'app_user',
      entityId: user.id,
      ipAddress,
    });
  }
}
