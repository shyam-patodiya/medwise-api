import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { SessionRevokeService } from '../../session-revoke/application/session-revoke.service.js';
import type { SignInUser } from '../../user/application/user-sign-in.service.js';
import { CodesService } from './codes.service.js';
import { confirmedContacts } from './contacts.js';
import { OtpSender } from './otp-sender.js';

/** What follows a completed contact change or recovery (DEC-53 (6)). */
@Injectable()
export class AccountCompletionService {
  constructor(
    private readonly codes: CodesService,
    private readonly revoking: SessionRevokeService,
    private readonly sender: OtpSender,
  ) {}

  /** In the transaction of the change: every earlier session and code ends. */
  async endAccess(
    client: PoolClient,
    before: SignInUser,
    newContact: string,
  ): Promise<void> {
    // Codes first: a sign-in that is using one finishes before its session is revoked.
    await this.codes.endAll(client, [...confirmedContacts(before), newContact]);
    await this.revoking.revokeUser(client, before.id);
  }

  /** After the commit. Only email can be sent until an SMS provider is chosen. */
  tellPreviousContacts(before: SignInUser, what: string): void {
    for (const to of confirmedContacts(before)) {
      if (to.includes('@')) void this.sender.notify(to, what);
    }
  }
}
