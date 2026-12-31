import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import type { Env } from '../../../config/env.validation.js';

export type CodeChannel = 'email' | 'sms';

const CONNECTION_TIMEOUT_MS = 10_000;
const SOCKET_TIMEOUT_MS = 20_000;
/** A plain (not encrypted) connection is allowed only to these hosts, for a test. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * Delivers codes and account notices by SMTP when SMTP_USER and SMTP_PASSWORD
 * are set. No SMS provider is chosen yet. A code that cannot be delivered is
 * refused; no code is ever written to a log (DEC-53).
 */
@Injectable()
export class OtpSender {
  private readonly logger = new Logger(OtpSender.name);
  private transporter: Transporter | undefined;

  constructor(private readonly config: ConfigService<Env, true>) {}

  assertConfigured(channel: CodeChannel): void {
    if (this.sendsEmail(channel)) return;
    throw new ApiException(
      503,
      'CODE_SENDING_NOT_CONFIGURED',
      'Codes cannot be sent to this contact yet.',
    );
  }

  /** Never throws: the caller answers the same whether or not the send works. */
  async send(channel: CodeChannel, to: string, code: string): Promise<void> {
    this.assertConfigured(channel);
    try {
      await this.transport().sendMail({
        from: this.config.get('MAIL_FROM', { infer: true }),
        to,
        subject: 'Your Medwise sign-in code',
        text: `Your sign-in code is ${code}. It works for 5 minutes. If you did not ask for it, ignore this email.`,
        html: `<p>Your sign-in code is</p><p style="font-size:24px;letter-spacing:4px"><strong>${code}</strong></p><p>It works for 5 minutes. If you did not ask for it, ignore this email.</p>`,
      });
      this.logger.log('A sign-in code was emailed.');
    } catch (error) {
      // Only the codes: the full text can hold the address or the mail.
      const { code: reason, responseCode } = (error ?? {}) as {
        code?: string;
        responseCode?: number;
      };
      this.logger.error(
        `The sign-in email was not sent (${reason ?? 'unknown'} ${responseCode ?? ''})`,
      );
    }
  }

  /** Tells a person that their account changed. Never throws. */
  async notify(to: string, text: string): Promise<void> {
    if (!this.sendsEmail('email')) return;
    try {
      await this.transport().sendMail({
        from: this.config.get('MAIL_FROM', { infer: true }),
        to,
        subject: 'Your Medwise sign-in was changed',
        text,
      });
    } catch {
      this.logger.error('An account notice was not sent.');
    }
  }

  private sendsEmail(channel: CodeChannel): boolean {
    return (
      channel === 'email' &&
      Boolean(this.config.get('SMTP_USER', { infer: true })) &&
      Boolean(this.config.get('SMTP_PASSWORD', { infer: true }))
    );
  }

  private transport(): Transporter {
    const host = this.config.get('SMTP_HOST', { infer: true });
    const secure = this.config.get('SMTP_SECURE', { infer: true });
    this.transporter ??= createTransport({
      host,
      port: this.config.get('SMTP_PORT', { infer: true }),
      secure,
      // With STARTTLS the password must never travel in plain text.
      requireTLS: !secure && !LOCAL_HOSTS.has(host),
      auth: {
        user: this.config.get('SMTP_USER', { infer: true }),
        pass: this.config.get('SMTP_PASSWORD', { infer: true }),
      },
      connectionTimeout: CONNECTION_TIMEOUT_MS,
      greetingTimeout: CONNECTION_TIMEOUT_MS,
      socketTimeout: SOCKET_TIMEOUT_MS,
    });
    return this.transporter;
  }
}
