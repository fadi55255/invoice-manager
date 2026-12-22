import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  sendEmail: vi.fn(),
  logActivity: vi.fn(),
}));

vi.mock('../src/config/pool.js', () => ({
  query: mocks.query,
}));

vi.mock('../src/shared/email/email.service.js', () => ({
  sendEmail: mocks.sendEmail,
}));

vi.mock('../src/modules/activity-logs/activityLog.js', () => ({
  logActivity: mocks.logActivity,
}));

import app from '../src/app.js';
import { env } from '../src/config/env.js';

const COMPANY_ID = '00000000-0000-4000-8000-0000000000c1';
const OTHER_COMPANY_ID = '00000000-0000-4000-8000-0000000000c2';
const INVOICE_ID = '00000000-0000-4000-8000-000000000101';

const USERS = {
  viewer: {
    id: '00000000-0000-4000-8000-000000000011',
    email: 'viewer@example.com',
    role: 'viewer',
    company_id: COMPANY_ID,
    membership_status: 'active',
  },
  accountant: {
    id: '00000000-0000-4000-8000-000000000012',
    email: 'accountant@example.com',
    role: 'accountant',
    company_id: COMPANY_ID,
    membership_status: 'active',
  },
  admin: {
    id: '00000000-0000-4000-8000-000000000013',
    email: 'admin@example.com',
    role: 'admin',
    company_id: COMPANY_ID,
    membership_status: 'active',
  },
};

function makeToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role },
    env.jwtSecret,
    { expiresIn: '1h' }
  );
}

const SAMPLE_INVOICE = {
  id: INVOICE_ID,
  company_id: COMPANY_ID,
  number: 'INV-2026-0001',
  direction: 'vente',
  status: 'overdue',
  due_date: '2026-12-01',
  balance: 1500,
  contact_name: 'Client Test',
  contact_email: 'client@example.com',
  company_name: 'Ma Société',
};

const SAMPLE_REMINDER = {
  id: '00000000-0000-4000-8000-000000000201',
  company_id: COMPANY_ID,
  invoice_id: INVOICE_ID,
  reminder_period: 'manual_1700000000000',
  offset_days: 0,
  scheduled_for: '2026-12-23',
  sent_at: '2026-12-23T00:00:00.000Z',
  recipient_email: 'client@example.com',
  status: 'sent',
  error_message: null,
  created_at: '2026-12-23T00:00:00.000Z',
};

function setupDbMock(user) {
  mocks.query.mockImplementation(async (sql, params) => {
    if (sql.includes('FROM users WHERE id = $1')) {
      return { rowCount: 1, rows: [user] };
    }
    if (sql.includes('FROM invoices i')) {
      return { rowCount: 1, rows: [SAMPLE_INVOICE] };
    }
    if (sql.includes('SELECT sent_at') && sql.includes('FROM reminders')) {
      return { rowCount: 1, rows: [{ sent_at: SAMPLE_REMINDER.sent_at }] };
    }
    if (sql.includes('FROM reminders') && sql.includes('ORDER BY COALESCE')) {
      return { rowCount: 1, rows: [SAMPLE_REMINDER] };
    }
    if (sql.includes('INSERT INTO reminders')) {
      return { rowCount: 1, rows: [SAMPLE_REMINDER] };
    }
    throw new Error(`Unexpected query in test: ${sql} (${JSON.stringify(params)})`);
  });
}

describe('reminders routes', () => {
  beforeEach(() => {
    mocks.query.mockReset();
    mocks.sendEmail.mockReset();
    mocks.logActivity.mockReset();
    mocks.sendEmail.mockResolvedValue({ messageId: 'mock-message-id' });
    mocks.logActivity.mockResolvedValue(undefined);
  });

  it('allows a viewer to read the reminder log', async () => {
    setupDbMock(USERS.viewer);

    const res = await request(app)
      .get(`/api/reminders/invoice/${INVOICE_ID}`)
      .set('Authorization', `Bearer ${makeToken(USERS.viewer)}`);

    expect(res.status).toBe(200);
    expect(res.body.data.reminders).toHaveLength(1);
    expect(res.body.data.lastReminderAt).toBe(SAMPLE_REMINDER.sent_at);

    const invoiceLookup = mocks.query.mock.calls.find(([sql]) =>
      sql.includes('FROM invoices i')
    );
    expect(invoiceLookup[1]).toEqual([COMPANY_ID, INVOICE_ID]);
  });

  it('returns 403 when a viewer tries to send a reminder', async () => {
    setupDbMock(USERS.viewer);

    const res = await request(app)
      .post(`/api/reminders/invoice/${INVOICE_ID}`)
      .set('Authorization', `Bearer ${makeToken(USERS.viewer)}`)
      .send({ message: 'Please pay' });

    expect(res.status).toBe(403);
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it.each(['admin', 'accountant'])(
    'allows %s to send a manual reminder using req.user.company_id',
    async (role) => {
      const user = USERS[role];
      setupDbMock(user);

      const res = await request(app)
        .post(`/api/reminders/invoice/${INVOICE_ID}`)
        .set('Authorization', `Bearer ${makeToken(user)}`)
        .send({
          companyId: OTHER_COMPANY_ID,
          company_id: OTHER_COMPANY_ID,
          message: 'Friendly reminder',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.reminder.id).toBe(SAMPLE_REMINDER.id);
      expect(res.body.data.lastReminderAt).toBe(SAMPLE_REMINDER.sent_at);
      expect(mocks.sendEmail).toHaveBeenCalledTimes(1);

      const invoiceLookup = mocks.query.mock.calls.find(([sql]) =>
        sql.includes('FROM invoices i')
      );
      expect(invoiceLookup[1]).toEqual([COMPANY_ID, INVOICE_ID]);

      const insertCall = mocks.query.mock.calls.find(([sql]) =>
        sql.includes('INSERT INTO reminders')
      );
      expect(insertCall[1][0]).toBe(COMPANY_ID);
      expect(insertCall[1][1]).toBe(INVOICE_ID);
      expect(mocks.logActivity).toHaveBeenCalledWith(
        expect.objectContaining({ companyId: COMPANY_ID, userId: user.id })
      );
    }
  );

  it('ignores a spoofed companyId in query params on GET', async () => {
    setupDbMock(USERS.viewer);

    const res = await request(app)
      .get(`/api/reminders/invoice/${INVOICE_ID}?companyId=${OTHER_COMPANY_ID}&company_id=${OTHER_COMPANY_ID}`)
      .set('Authorization', `Bearer ${makeToken(USERS.viewer)}`);

    expect(res.status).toBe(200);
    const reminderQueries = mocks.query.mock.calls.filter(([sql]) =>
      sql.includes('WHERE company_id = $1') || sql.includes('WHERE i.company_id = $1')
    );
    expect(reminderQueries.length).toBeGreaterThan(0);
    for (const [, params] of reminderQueries) {
      expect(params[0]).toBe(COMPANY_ID);
    }
  });

  it('returns 400 for an invalid invoiceId on GET and POST', async () => {
    setupDbMock(USERS.admin);
    const token = makeToken(USERS.admin);

    const getRes = await request(app)
      .get('/api/reminders/invoice/not-a-uuid')
      .set('Authorization', `Bearer ${token}`);
    expect(getRes.status).toBe(400);
    expect(getRes.body.error.code).toBe('VALIDATION_ERROR');

    const postRes = await request(app)
      .post('/api/reminders/invoice/not-a-uuid')
      .set('Authorization', `Bearer ${token}`)
      .send({ message: 'Hi' });
    expect(postRes.status).toBe(400);
    expect(postRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });
});
