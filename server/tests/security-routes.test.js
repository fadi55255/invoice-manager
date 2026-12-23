import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { PERMISSIONS, can } from '../src/shared/permissions.js';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  sendEmail: vi.fn(),
  generatePdf: vi.fn(),
  logActivity: vi.fn(),
  writeAttachment: vi.fn(),
  readAttachment: vi.fn(),
  removeAttachment: vi.fn(),
}));

vi.mock('../src/config/pool.js', () => ({
  query: (...args) => mocks.query(...args),
  pool: {
    query: (...args) => mocks.query(...args),
    connect: async () => ({
      query: (...args) => mocks.query(...args),
      release: vi.fn(),
    }),
  },
}));
vi.mock('../src/shared/email/email.service.js', () => ({
  sendEmail: (...args) => mocks.sendEmail(...args),
  pdfAttachment: (filename, content) => ({ filename, content }),
}));
vi.mock('../src/shared/pdf/pdf.service.js', () => ({
  generateInvoicePdf: (...args) => mocks.generatePdf(...args),
}));
vi.mock('../src/modules/activity-logs/activityLog.js', () => ({
  logActivity: (...args) => mocks.logActivity(...args),
}));
vi.mock('../src/modules/attachments/attachments.storage.js', () => ({
  MAX_ATTACHMENT_SIZE: 5 * 1024 * 1024,
  detectAttachmentType: () => ({ mimeType: 'application/pdf', extension: 'pdf' }),
  sanitizeOriginalName: (name) => name,
  writeAttachment: (...args) => mocks.writeAttachment(...args),
  readAttachment: (...args) => mocks.readAttachment(...args),
  removeAttachment: (...args) => mocks.removeAttachment(...args),
}));

import app from '../src/app.js';
import { env } from '../src/config/env.js';

const COMPANY = '00000000-0000-4000-8000-0000000000c1';
const OTHER_COMPANY = '00000000-0000-4000-8000-0000000000c2';
const RECORD = '00000000-0000-4000-8000-000000000101';
const LINKED_RECORD = '00000000-0000-4000-8000-000000000102';

const userFor = (role) => ({
  id: `00000000-0000-4000-8000-00000000001${role === 'admin' ? '3' : role === 'accountant' ? '2' : '1'}`,
  email: `${role}@example.test`,
  role,
  company_id: COMPANY,
  membership_status: 'active',
});

const tokenFor = (user) => jwt.sign(
  { sub: user.id, role: user.role, email: user.email },
  env.jwtSecret,
  { expiresIn: '1h' }
);

const companyWriteRequests = [
  ['patch', '/api/business/me', 'company.update'],
  ['patch', `/api/business/requests/${RECORD}/approve`, 'members.manage'],
  ['patch', `/api/business/requests/${RECORD}/reject`, 'members.manage'],
  ['patch', `/api/business/members/${RECORD}/role`, 'members.manage'],
  ['delete', `/api/business/members/${RECORD}`, 'members.manage'],
  ['post', '/api/contacts', 'contacts.create'],
  ['put', `/api/contacts/${RECORD}`, 'contacts.update'],
  ['patch', `/api/contacts/${RECORD}`, 'contacts.update'],
  ['patch', `/api/contacts/${RECORD}/archive`, 'contacts.archive'],
  ['patch', `/api/contacts/${RECORD}/restore`, 'contacts.archive'],
  ['delete', `/api/contacts/${RECORD}`, 'contacts.archive'],
  ['post', '/api/invoices', 'invoices.create'],
  ['post', `/api/invoices/${RECORD}/reminder`, 'reminders.send'],
  ['post', `/api/invoices/${RECORD}/send`, 'invoices.send'],
  ['post', `/api/invoices/${RECORD}/resend`, 'invoices.send'],
  ['patch', `/api/invoices/${RECORD}/archive`, 'invoices.update'],
  ['patch', `/api/invoices/${RECORD}/restore`, 'invoices.update'],
  ['post', `/api/invoices/${RECORD}/attachments`, 'invoices.update'],
  ['post', `/api/invoices/${RECORD}/void-request`, 'invoices.void_request'],
  ['post', `/api/invoices/${RECORD}/void-approve`, 'invoices.void'],
  ['post', `/api/invoices/${RECORD}/void-reject`, 'invoices.void'],
  ['put', `/api/invoices/${RECORD}/draft`, 'invoices.update'],
  ['delete', `/api/invoices/${RECORD}/draft`, 'invoices.update'],
  ['delete', `/api/attachments/${RECORD}`, 'invoices.update'],
  ['post', '/api/payments', 'payments.record'],
  ['post', '/api/users', 'members.manage'],
  ['patch', `/api/users/${RECORD}/role`, 'members.manage'],
  ['patch', `/api/users/${RECORD}/deactivate`, 'members.manage'],
  ['patch', `/api/users/${RECORD}/reactivate`, 'members.manage'],
  ['patch', '/api/profile', 'profile.update'],
  ['patch', '/api/profile/password', 'profile.update'],
  ['post', '/api/business/leave', 'business.leave'],
];

const viewerDeniedRequests = companyWriteRequests.filter(([, , action]) => !can('viewer', action));

function openRequest(method, path, user) {
  const call = request(app)[method](path).set('Authorization', `Bearer ${tokenFor(user)}`);
  return ['get', 'delete'].includes(method) ? call : call.send({});
}

function setupDatabase(user, handler = async () => ({ rowCount: 0, rows: [] })) {
  mocks.query.mockImplementation(async (sql, params = []) => {
    if (sql.includes('FROM users WHERE id = $1') && sql.includes('membership_status')) {
      return { rowCount: 1, rows: [user] };
    }
    return handler(sql, params);
  });
}

beforeEach(() => {
  mocks.query.mockReset();
  mocks.sendEmail.mockReset().mockResolvedValue(undefined);
  mocks.generatePdf.mockReset().mockResolvedValue({ buffer: Buffer.from('%PDF mock'), filename: 'invoice.pdf' });
  mocks.logActivity.mockReset().mockResolvedValue(undefined);
  mocks.writeAttachment.mockReset().mockResolvedValue(`${COMPANY}/${RECORD}.pdf`);
  mocks.readAttachment.mockReset().mockResolvedValue(Buffer.from('%PDF mock'));
  mocks.removeAttachment.mockReset().mockResolvedValue(undefined);
});

describe('permission-gated write routes', () => {
  it('returns 403 to a viewer on every staff or admin write route before writing or sending', async () => {
    const viewer = userFor('viewer');
    setupDatabase(viewer);

    for (const [method, path, action] of viewerDeniedRequests) {
      expect(can('viewer', action), `${method.toUpperCase()} ${path} must not be viewer-writeable`).toBe(false);
      const response = await openRequest(method, path, viewer);
      expect(response.status, `${method.toUpperCase()} ${path}`).toBe(403);
    }

    expect(mocks.query).toHaveBeenCalledTimes(viewerDeniedRequests.length);
    expect(mocks.query.mock.calls.every(([sql]) => sql.includes('FROM users WHERE id = $1'))).toBe(true);
    expect(mocks.sendEmail).not.toHaveBeenCalled();
    expect(mocks.logActivity).not.toHaveBeenCalled();
    expect(mocks.writeAttachment).not.toHaveBeenCalled();
    expect(mocks.removeAttachment).not.toHaveBeenCalled();
  });

  it('matches every protected write route to its permission table roles', async () => {
    for (const role of ['admin', 'accountant', 'viewer']) {
      const user = userFor(role);
      setupDatabase(user);
      for (const [method, path, action] of companyWriteRequests) {
        const response = await openRequest(method, path, user);
        expect(response.status === 403, `${role}: ${method.toUpperCase()} ${path}`).toBe(!PERMISSIONS[action].includes(role));
      }
    }
  });

  it('keeps viewer self-service profile changes and company leave allowed by the permission table', async () => {
    const viewer = userFor('viewer');
    setupDatabase(viewer, async (sql, params) => {
      if (sql.includes('UPDATE users SET username')) {
        return { rowCount: 1, rows: [{ ...viewer, username: params[1] }] };
      }
      if (sql.includes('SELECT id, name, identifier FROM companies')) {
        return { rowCount: 1, rows: [{ id: COMPANY, name: 'Entreprise A', identifier: 'A-1' }] };
      }
      if (sql.includes('SET company_id = NULL') && sql.includes('membership_status = \'active\'')) {
        return { rowCount: 1, rows: [{ ...viewer, company_id: null, role: null, membership_status: 'left' }] };
      }
      return { rowCount: 0, rows: [] };
    });
    const auth = { Authorization: `Bearer ${tokenFor(viewer)}` };

    const profile = await request(app).patch('/api/profile').set(auth).send({ username: 'Observed User' });
    const leave = await request(app).post('/api/business/leave').set(auth).send({});
    expect(profile.status).toBe(200);
    expect(profile.body.data.username).toBe('Observed User');
    expect(leave.status).toBe(200);
    const leaveQuery = mocks.query.mock.calls.find(([sql]) => sql.includes('SET company_id = NULL'));
    expect(leaveQuery[1]).toEqual([viewer.id, COMPANY]);
  });

  it('does not let a viewer use linked IDs from another company', async () => {
    const viewer = userFor('viewer');
    setupDatabase(viewer);
    const auth = { Authorization: `Bearer ${tokenFor(viewer)}` };

    const invoice = await request(app).get(`/api/invoices/${RECORD}`).set(auth)
      .query({ companyId: OTHER_COMPANY, contactId: LINKED_RECORD });
    const contact = await request(app).get(`/api/contacts/${LINKED_RECORD}`).set(auth)
      .query({ companyId: OTHER_COMPANY });
    const invoiceWrites = await request(app).post(`/api/invoices/${RECORD}/attachments`).set(auth)
      .field('company_id', OTHER_COMPANY)
      .attach('file', Buffer.from('%PDF mock'), 'fichier.pdf');

    expect(invoice.status).toBe(404);
    expect(contact.status).toBe(404);
    expect(invoiceWrites.status).toBe(403);
    expect(mocks.writeAttachment).not.toHaveBeenCalled();
  });

  it('lets a viewer read dashboard, contacts, invoices, payments and download a sales invoice PDF', async () => {
    const viewer = userFor('viewer');
    setupDatabase(viewer, async (sql) => {
      if (sql.includes('SELECT id FROM invoices WHERE id = $1 AND company_id = $2')) {
        return { rowCount: 1, rows: [{ id: RECORD }] };
      }
      if (sql.includes('FROM invoices i') && sql.includes('JOIN companies')) {
        return {
          rowCount: 1,
          rows: [{
            id: RECORD, number: 'INV-2026-0001', contact_id: LINKED_RECORD,
            contact_name: 'Client', contact_email: 'client@example.test', direction: 'vente',
            issue_date: '2026-12-01', due_date: '2026-12-31', subtotal: 10, tax_total: 0,
            total: 10, paid_amount: 0, balance: 10, status: 'sent', void_status: 'none',
            is_archived: false, contact_id_full: LINKED_RECORD, contact_type: 'client',
            contact_full_name: 'Client', company_id_full: COMPANY, company_name: 'Entreprise A',
          }],
        };
      }
      if (sql.includes('FROM invoices i') && sql.includes('c.name AS contact_name')) {
        return {
          rowCount: 1,
          rows: [{ id: RECORD, number: 'INV-2026-0001', contact_id: LINKED_RECORD,
            contact_name: 'Client', contact_email: 'client@example.test', direction: 'vente',
            issue_date: '2026-12-01', due_date: '2026-12-31', subtotal: 10, tax_total: 0,
            total: 10, paid_amount: 0, balance: 10, status: 'sent', is_archived: false }],
        };
      }
      return { rowCount: 0, rows: [] };
    });
    const auth = { Authorization: `Bearer ${tokenFor(viewer)}` };

    expect((await request(app).get('/api/dashboard').set(auth)).status).toBe(200);
    expect((await request(app).get('/api/contacts').set(auth)).status).toBe(200);
    expect((await request(app).get('/api/invoices').set(auth)).status).toBe(200);
    expect((await request(app).get(`/api/invoices/${RECORD}`).set(auth)).status).toBe(200);
    expect((await request(app).get('/api/payments/overview').set(auth)).status).toBe(200);
    expect((await request(app).get('/api/payments/payable-invoices').set(auth)).status).toBe(200);

    const pdf = await request(app).get(`/api/invoices/${RECORD}/pdf`).set(auth);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(mocks.generatePdf).toHaveBeenCalledWith(RECORD, COMPANY);
    const linkedInvoiceReads = mocks.query.mock.calls.filter(([sql]) =>
      sql.includes('FROM invoices i') && sql.includes('JOIN contacts c')
    );
    expect(linkedInvoiceReads.length).toBeGreaterThan(0);
    expect(linkedInvoiceReads.every(([sql]) => sql.includes('c.company_id = i.company_id'))).toBe(true);
  });

  it('binds contact reads, edits, archives and invoice-linked counts to the authenticated company', async () => {
    const accountant = userFor('accountant');
    setupDatabase(accountant);
    const auth = { Authorization: `Bearer ${tokenFor(accountant)}` };

    expect((await request(app).get(`/api/contacts/${LINKED_RECORD}`).set(auth)).status).toBe(404);
    expect((await request(app).patch(`/api/contacts/${LINKED_RECORD}`).set(auth).send({ name: 'X' })).status).toBe(404);
    expect((await request(app).delete(`/api/contacts/${LINKED_RECORD}`).set(auth)).status).toBe(404);

    const scopedContactCalls = mocks.query.mock.calls.filter(([sql]) =>
      sql.includes('FROM contacts c') || sql.includes('UPDATE contacts')
    );
    expect(scopedContactCalls.length).toBeGreaterThan(0);
    expect(scopedContactCalls.every(([sql, params]) =>
      sql.includes('company_id') && params.includes(COMPANY)
    )).toBe(true);
    const contactArchiveSql = mocks.query.mock.calls.find(([sql]) => sql.includes('UPDATE contacts'))?.[0] || '';
    expect(contactArchiveSql).toContain('i.company_id = contacts.company_id');
  });

  it('rejects a foreign contact when creating an invoice or updating a draft', async () => {
    const accountant = userFor('accountant');
    setupDatabase(accountant, async (sql) => {
      if (sql.includes('SELECT * FROM invoices WHERE id = $1 AND company_id = $2 FOR UPDATE')) {
        return { rowCount: 1, rows: [{
          id: RECORD, number: 'INV-2026-0001', status: 'draft', direction: 'vente',
          contact_id: RECORD, issue_date: '2026-12-01', due_date: '2026-12-31',
          notes: '', void_status: null,
        }] };
      }
      return { rowCount: 0, rows: [] };
    });
    const auth = { Authorization: `Bearer ${tokenFor(accountant)}` };
    const invoiceInput = {
      direction: 'vente', contactId: LINKED_RECORD, issueDate: '2026-12-01',
      dueDate: '2026-12-31', items: [{ description: 'Service', quantity: 1, unitPrice: 100, taxRate: 0 }],
    };

    const created = await request(app).post('/api/invoices').set(auth).send(invoiceInput);
    expect(created.status).toBe(400);
    const createdContactLookup = mocks.query.mock.calls.find(([sql]) =>
      sql.includes('SELECT id FROM contacts')
    );
    expect(createdContactLookup[1]).toEqual([LINKED_RECORD, 'client', COMPANY]);
    expect(mocks.query.mock.calls.some(([sql]) => sql.includes('INSERT INTO invoices'))).toBe(false);

    mocks.query.mockClear();
    const updated = await request(app).put(`/api/invoices/${RECORD}/draft`).set(auth).send({
      contactId: LINKED_RECORD,
      items: [{ description: 'Service', quantity: 1, unitPrice: 100, taxRate: 0 }],
    });
    expect(updated.status).toBe(400);
    const draftContactLookup = mocks.query.mock.calls.find(([sql]) =>
      sql.includes('SELECT 1 FROM contacts')
    );
    expect(draftContactLookup[1]).toEqual([LINKED_RECORD, COMPANY, 'client']);
    expect(mocks.query.mock.calls.some(([sql]) => sql.includes('UPDATE invoices'))).toBe(false);
  });

  it('scopes company and dashboard reads to the authenticated company, ignoring spoofed IDs', async () => {
    const viewer = userFor('viewer');
    setupDatabase(viewer, async (sql) => {
      if (sql.includes('FROM companies WHERE id = $1')) {
        return { rowCount: 1, rows: [{ id: COMPANY, name: 'Entreprise A', identifier: 'A-1' }] };
      }
      return { rowCount: 0, rows: [] };
    });
    const auth = { Authorization: `Bearer ${tokenFor(viewer)}` };

    const company = await request(app).get('/api/business/me').set(auth).query({ companyId: OTHER_COMPANY });
    const dashboard = await request(app).get('/api/dashboard').set(auth).query({ companyId: OTHER_COMPANY });
    expect(company.status).toBe(200);
    expect(company.body.data.id).toBe(COMPANY);
    expect(dashboard.status).toBe(200);

    const companyLookup = mocks.query.mock.calls.find(([sql]) => sql.includes('FROM companies WHERE id = $1'));
    expect(companyLookup[1]).toEqual([COMPANY]);
    const dashboardReads = mocks.query.mock.calls.filter(([sql]) =>
      sql.includes('FROM invoices') || sql.includes('FROM payments p')
    );
    expect(dashboardReads.length).toBe(2);
    expect(dashboardReads.every(([, params]) => params[0] === COMPANY)).toBe(true);
  });

  it('denies payment writes and reads another company’s invoice as not found', async () => {
    const accountant = userFor('accountant');
    setupDatabase(accountant);
    const auth = { Authorization: `Bearer ${tokenFor(accountant)}` };

    const response = await request(app).post('/api/payments').set(auth).send({
      invoice_id: LINKED_RECORD,
      amount: 10,
      payment_date: '2026-12-23',
      method: 'cash',
    });
    expect(response.status).toBe(404);
    const invoiceLookup = mocks.query.mock.calls.find(([sql]) => sql.includes('FOR UPDATE'));
    expect(invoiceLookup[0]).toContain('WHERE id = $1 AND company_id = $2');
    expect(invoiceLookup[1]).toEqual([LINKED_RECORD, COMPANY]);
    expect(mocks.query.mock.calls.some(([sql]) => sql.includes('INSERT INTO payments'))).toBe(false);
  });
});
