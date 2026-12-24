import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ createTransport: vi.fn(), verify: vi.fn(), sendMail: vi.fn() }));
vi.mock('nodemailer', () => ({ default: { createTransport: mocks.createTransport } }));

import { sendEmail, verifyEmailConnection } from '../src/shared/email/email.service.js';
import { env } from '../src/config/env.js';

describe('SMTP transport', () => {
  beforeEach(() => {
    mocks.createTransport.mockReset();
    mocks.verify.mockReset().mockResolvedValue(true);
    mocks.sendMail.mockReset().mockResolvedValue({ messageId: 'sent' });
    mocks.createTransport.mockReturnValue({ verify: mocks.verify, sendMail: mocks.sendMail });
    env.smtp.host = 'smtp.example.test';
    env.smtp.port = 587;
    env.smtp.secure = false;
    env.smtp.user = 'mailer';
    env.smtp.pass = 'secret';
    env.smtp.from = 'Invoice Manager <billing@example.test>';
  });

  it('uses SMTP authentication for mail and connection verification', async () => {
    await verifyEmailConnection();
    await sendEmail({ to: 'client@example.test', subject: 'Invoice', text: 'Invoice' });
    expect(mocks.createTransport).toHaveBeenCalledWith(expect.objectContaining({ auth: { user: 'mailer', pass: 'secret' } }));
    expect(mocks.verify).toHaveBeenCalledTimes(1);
    expect(mocks.sendMail).toHaveBeenCalledWith(expect.objectContaining({ from: env.smtp.from }));
  });
});
