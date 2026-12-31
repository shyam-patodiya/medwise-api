import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import {
  hashSecret,
  verifySecret,
} from '../../../common/security/secret-hash.js';
import { DatabaseService } from '../../../database/database.service.js';
import { OtpSender, type CodeChannel } from './otp-sender.js';

export const CODE_MINUTES = 5;
export const CODE_ATTEMPTS = 3;
export const RESEND_SECONDS = 30;
/** After this many codes, each further one waits for the lock time. */
export const CODES_PER_WINDOW = 4;
export const CODE_WINDOW_MINUTES = 30;

export type CodePurpose = 'signin' | 'change' | 'recovery' | 'invitation';
export type ContactType = 'mobile' | 'email';

/** What a code is for. Limits and codes of one purpose never touch another. */
export interface CodeTarget {
  purpose: CodePurpose;
  requestId?: string | null;
  to: string;
}

export interface CodeAttempt {
  id: string;
  codeHash: string;
  attempts: number;
}

export const channelOf = (type: ContactType): CodeChannel =>
  type === 'email' ? 'email' : 'sms';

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

/** One-time codes (AUT-02): making, limiting, checking and ending them. */
@Injectable()
export class CodesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly sender: OtpSender,
  ) {}

  /**
   * Makes a code and sends it when `deliver` says so. The limits hold the same
   * for a known and an unknown destination, so accounts cannot be probed.
   */
  async send(
    target: CodeTarget,
    type: ContactType,
    deliver: (client: PoolClient) => Promise<boolean> | boolean = () => true,
  ): Promise<void> {
    const channel = channelOf(type);
    this.sender.assertConfigured(channel);
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const codeHash = await hashSecret(code);
    const { purpose, requestId, to } = target;

    const wanted = await this.database.withAuth(async (client) => {
      // One request at a time for each destination, so the limits hold.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [to]);
      await this.checkSendLimits(client, purpose, to);
      await client.query(
        `UPDATE otp_code SET consumed_at = now()
         WHERE destination = $1 AND purpose = $2 AND consumed_at IS NULL`,
        [to, purpose],
      );
      await client.query(
        `INSERT INTO otp_code (channel, destination, code_hash, expires_at, purpose, request_id)
         VALUES ($1, $2, $3, now() + make_interval(mins => $4), $5, $6)`,
        [channel, to, codeHash, CODE_MINUTES, purpose, requestId ?? null],
      );
      return deliver(client);
    });
    // Not awaited: a slow or failing mail server must not show who is registered.
    if (wanted) void this.sender.send(channel, to, code);
  }

  /** Counts a try and commits it before the code is checked. */
  attempt(target: CodeTarget): Promise<CodeAttempt | undefined> {
    return this.database.withAuth(async (client) => {
      const { rows } = await client.query(
        `UPDATE otp_code SET
           attempts = attempts + 1,
           expires_at = CASE WHEN attempts + 1 >= $4
                             THEN now() + make_interval(mins => $5) ELSE expires_at END
         WHERE id = (SELECT id FROM otp_code WHERE destination = $1 AND purpose = $2
                       AND request_id IS NOT DISTINCT FROM $3 ORDER BY created_at DESC LIMIT 1)
           AND attempts < $4 AND consumed_at IS NULL AND expires_at > now()
         RETURNING id, code_hash AS "codeHash", attempts`,
        [
          target.to,
          target.purpose,
          target.requestId ?? null,
          CODE_ATTEMPTS,
          CODE_MINUTES,
        ],
      );
      return rows[0] as CodeAttempt | undefined;
    });
  }

  async matches(code: string, attempt?: CodeAttempt): Promise<boolean> {
    return !!attempt && verifySecret(code, attempt.codeHash);
  }

  /** The error for a try that failed. */
  async refusal(
    target: CodeTarget,
    attempt?: CodeAttempt,
  ): Promise<ApiException> {
    if (attempt) {
      return attempt.attempts === CODE_ATTEMPTS
        ? locked(CODE_MINUTES * 60)
        : wrongCode();
    }
    const { rows } = await this.database.withAuth((client) =>
      client.query(
        `SELECT attempts, consumed_at IS NOT NULL AS used,
                extract(epoch FROM expires_at - now())::float8 AS left
         FROM otp_code WHERE destination = $1 AND purpose = $2 ORDER BY created_at DESC LIMIT 1`,
        [target.to, target.purpose],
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

  /** The right code of this request, or the error. Use consume() with the change it allows. */
  async check(target: CodeTarget, code: string): Promise<string> {
    const attempt = await this.attempt(target);
    if (await this.matches(code, attempt)) return attempt!.id;
    throw await this.refusal(target, attempt);
  }

  /** A code works once, also when two requests arrive together. */
  async consume(client: PoolClient, codeId: string): Promise<void> {
    const used = await client.query(
      'UPDATE otp_code SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL',
      [codeId],
    );
    if (used.rowCount !== 1) throw wrongCode();
  }

  /** Ends every open code of these destinations, after a contact or account change. */
  async endAll(client: PoolClient, destinations: string[]): Promise<void> {
    await client.query(
      `UPDATE otp_code SET consumed_at = now()
       WHERE destination = ANY ($1::text[]) AND consumed_at IS NULL`,
      [destinations],
    );
  }

  private async checkSendLimits(
    client: PoolClient,
    purpose: CodePurpose,
    to: string,
  ): Promise<void> {
    const { rows } = await client.query(
      `SELECT count(*)::int AS sent,
              extract(epoch FROM now() - max(created_at))::float8 AS "sinceLast",
              extract(epoch FROM max(expires_at) FILTER (WHERE attempts >= $2) - now())::float8 AS "lockedFor"
       FROM otp_code
       WHERE destination = $1 AND purpose = $4 AND created_at > now() - make_interval(mins => $3)`,
      [to, CODE_ATTEMPTS, CODE_WINDOW_MINUTES, purpose],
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
}
