import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  findByIdWithDetails: vi.fn(),
  sendEmail: vi.fn(),
  logActivity: vi.fn(),
}));

vi.mock('../src/config/pool.js', () => ({
  query: mocks.query,
}));

vi.mock('../src/modules/invoices/invoices.repository.js', () => ({
  invoicesRepository: {
    findByIdWithDetails: mocks.findByIdWithDetails,
  },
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
  number: 'INV-2026-0001',
  direction: 'vente',
  status: 'overdue',
  balance: 1500,
};

function setupAuthMock(user) {
  mocks.query.mockImplementation(async (sql) => {
    if (sql.includes('FROM users WHERE id = $1')) {
      return { rowCount: 1, rows: [user] };
    }
    throw new Error(`Unexpected query in test: ${sql}`);
  });
}

describe('POST /api/invoices/:id/reminder', () => {
  beforeEach(() => {
    mocks.query.mockReset();
    mocks.findByIdWithDetails.mockReset();
    mocks.sendEmail.mockReset();
    mocks.logActivity.mockReset();
    mocks.findByIdWithDetails.mockResolvedValue(SAMPLE_INVOICE);
    mocks.logActivity.mockResolvedValue(undefined);
  });

  it('returns 403 for a viewer and does not send or log anything', async () => {
    setupAuthMock(USERS.viewer);

    const res = await request(app)
      .post(`/api/invoices/${INVOICE_ID}/reminder`)
      .set('Authorization', `Bearer ${makeToken(USERS.viewer)}`)
      .send({});

    expect(res.status).toBe(403);
    expect(mocks.findByIdWithDetails).not.toHaveBeenCalled();
    expect(mocks.logActivity).not.toHaveBeenCalled();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it.each(['admin', 'accountant'])(
    'allows %s and uses req.user.company_id',
    async (role) => {
      const user = USERS[role];
      setupAuthMock(user);

      const res = await request(app)
        .post(`/api/invoices/${INVOICE_ID}/reminder?companyId=${OTHER_COMPANY_ID}&company_id=${OTHER_COMPANY_ID}`)
        .set('Authorization', `Bearer ${makeToken(user)}`)
        .send({
          companyId: OTHER_COMPANY_ID,
          company_id: OTHER_COMPANY_ID,
        });

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        invoiceId: INVOICE_ID,
        number: SAMPLE_INVOICE.number,
        reminded: true,
      });
      expect(mocks.findByIdWithDetails).toHaveBeenCalledWith(COMPANY_ID, INVOICE_ID);
      expect(mocks.logActivity).toHaveBeenCalledWith(
        expect.objectContaining({
          entityType: 'invoice',
          entityId: INVOICE_ID,
          action: 'reminder_sent',
          actor: expect.objectContaining({ id: user.id, company_id: COMPANY_ID }),
        })
      );
      expect(mocks.sendEmail).not.toHaveBeenCalled();
    }
  );
});
