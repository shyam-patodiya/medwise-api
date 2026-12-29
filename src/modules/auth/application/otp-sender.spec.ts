import type { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../../../config/env.validation.js';
import { OtpSender } from './otp-sender.js';

vi.mock('nodemailer', () => ({ createTransport: vi.fn() }));

const MAIL = {
  NODE_ENV: 'development',
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: 465,
  SMTP_SECURE: true,
  SMTP_USER: 'sender@example.com',
  SMTP_PASSWORD: 'x',
  MAIL_FROM: 'sender@example.com',
};
const sender = (env: Record<string, unknown>) =>
  new OtpSender({
    get: (key: string) => env[key],
  } as unknown as ConfigService<Env, true>);

describe('OtpSender', () => {
  it('emails the code, and does not fail when the server does', async () => {
    const sendMail = vi.fn().mockResolvedValueOnce({});
    vi.mocked(createTransport).mockReturnValue({ sendMail } as never);
    const otp = sender(MAIL);
    await otp.send('email', 'a@b.in', '123456');
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'a@b.in', from: 'sender@example.com' }),
    );
    sendMail.mockRejectedValueOnce(new Error('down'));
    await expect(
      otp.send('email', 'a@b.in', '123456'),
    ).resolves.toBeUndefined();
  });

  it('in production refuses a code it cannot deliver', () => {
    const production = { ...MAIL, NODE_ENV: 'production' };
    expect(() => sender(production).assertConfigured('email')).not.toThrow();
    expect(() => sender(production).assertConfigured('sms')).toThrow();
    expect(() =>
      sender({ ...production, SMTP_USER: '' }).assertConfigured('email'),
    ).toThrow();
  });
});
