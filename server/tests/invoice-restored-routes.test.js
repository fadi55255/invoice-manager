import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';

const mocks = vi.hoisted(() => ({ query: vi.fn(), sendEmail: vi.fn(), logActivity: vi.fn(), writeAttachment: vi.fn(), removeAttachment: vi.fn() }));
vi.mock('../src/config/pool.js', () => ({
  query: (...args) => mocks.query(...args),
  pool: { query: (...args) => mocks.query(...args), connect: async () => ({ query: (...args) => mocks.query(...args), release: vi.fn() }) },
}));
vi.mock('../src/shared/email/email.service.js', () => ({ sendEmail: mocks.sendEmail, pdfAttachment: (filename, buffer) => ({ filename, content: buffer }) }));
vi.mock('../src/modules/activity-logs/activityLog.js', () => ({ logActivity: mocks.logActivity }));
vi.mock('../src/modules/attachments/attachments.storage.js', () => ({
  MAX_ATTACHMENT_SIZE: 5 * 1024 * 1024,
  detectAttachmentType: () => ({ mimeType: 'application/pdf', extension: 'pdf' }),
  sanitizeOriginalName: (name) => name,
  writeAttachment: mocks.writeAttachment,
  removeAttachment: mocks.removeAttachment,
  readAttachment: vi.fn(),
}));

import app from '../src/app.js';
import { env } from '../src/config/env.js';

const COMPANY = '00000000-0000-4000-8000-0000000000c1';
const OTHER = '00000000-0000-4000-8000-0000000000c2';
const ID = '00000000-0000-4000-8000-000000000101';
const USER = (role) => ({ id: `00000000-0000-4000-8000-00000000001${role === 'admin' ? '3' : role === 'accountant' ? '2' : '1'}`, email: `${role}@example.com`, role, company_id: COMPANY, membership_status: 'active' });
const token = (user) => jwt.sign({ sub: user.id, email: user.email, role: user.role }, env.jwtSecret, { expiresIn: '1h' });
const invoiceRow = { id: ID, number: 'INV-2026-0001', supplier_reference: null, contact_id: '00000000-0000-4000-8000-000000000099', contact_name: 'Client', contact_email: 'client@example.com', direction: 'vente', issue_date: '2026-01-01', due_date: '2027-01-01', subtotal: 100, tax_total: 19, total: 119, paid_amount: 0, balance: 119, status: 'sent', void_reason: null };
const detailRow = {
  ...invoiceRow, supplier_reference: 'SUP-88', sent_at: '2026-01-02T10:00:00.000Z',
  void_status: 'rejected', void_requested_by: '00000000-0000-4000-8000-000000000201',
  void_requested_at: '2026-01-03T10:00:00.000Z', void_approved_by: '00000000-0000-4000-8000-000000000202',
  void_approved_at: '2026-01-04T10:00:00.000Z', void_rejection_reason: 'Reviewed', voided_at: null,
  created_by: '00000000-0000-4000-8000-000000000203', updated_by: '00000000-0000-4000-8000-000000000203',
  created_at: '2025-12-31T09:00:00.000Z', updated_at: '2026-01-04T10:00:00.000Z',
  contact_id_full: invoiceRow.contact_id, contact_type: 'client', contact_full_name: 'Client Full', contact_full_email: 'full@example.com',
  contact_phone: '555', contact_nif: 'NIF-1', contact_address: '1 Main', contact_city: 'Algiers', contact_postal_code: '16000',
  company_id_full: COMPANY, company_name: 'Invoice Co', company_identifier: 'CO-1', company_address: '2 Road', company_city: 'Oran',
  company_postal_code: '31000', company_country: 'DZ', company_phone: '123', company_email: 'co@example.com', company_tax_id: 'TAX-1', company_logo_url: '/logo.png',
  void_requested_by_username: 'Requester', void_requested_by_email: 'requester@example.com',
  void_approved_by_username: 'Approver', void_approved_by_email: 'approver@example.com',
  created_by_username: 'Creator', created_by_email: 'creator@example.com',
};

function setupDb(user, { invoiceFound = true } = {}) {
  let archived = false;
  mocks.query.mockImplementation(async (sql, params = []) => {
    if (sql.includes('FROM users WHERE id = $1')) return { rowCount: 1, rows: [user] };
    if (sql.includes('SET is_archived = $1')) {
      archived = Boolean(params[0]);
      return { rowCount: invoiceFound ? 1 : 0, rows: invoiceFound ? [{ id: ID }] : [] };
    }
    if (sql.includes('FROM invoices')) {
      if (sql.includes('JOIN companies')) return { rowCount: invoiceFound ? 1 : 0, rows: invoiceFound ? [{ ...detailRow, is_archived: archived }] : [] };
      if (sql.includes('FOR UPDATE')) return { rowCount: invoiceFound ? 1 : 0, rows: invoiceFound ? [{ ...invoiceRow, status: 'draft', void_status: null, void_reason: 'duplicate', is_overdue: false, has_balance: true }] : [] };
      return { rowCount: invoiceFound ? 1 : 0, rows: invoiceFound ? [invoiceRow] : [] };
    }
    if (sql.includes('SELECT description, quantity, unit_price, tax_rate, line_total, line_tax')) return { rowCount: 1, rows: [{ description: 'Existing service', quantity: '2', unit_price: '50', tax_rate: '19', line_total: '100', line_tax: '19' }] };
    if (sql.includes('FROM invoice_items')) return { rowCount: 0, rows: [] };
    if (sql.includes('FROM payments')) return { rowCount: 0, rows: [] };
    if (sql.includes('FROM contacts') && sql.includes('SELECT id FROM contacts')) return { rowCount: 1, rows: [{ id: invoiceRow.contact_id }] };
    if (sql.includes('FROM contacts') && sql.includes('type FROM contacts')) return { rowCount: 1, rows: [{ id: invoiceRow.contact_id, name: 'Client', type: 'client' }] };
    if (sql.includes('INSERT INTO invoice_counters')) return { rowCount: 1, rows: [{ last_seq: 1 }] };
    if (sql.includes('INSERT INTO invoices') && sql.includes('RETURNING id')) return { rowCount: 1, rows: [{ id: ID }] };
    if (sql.includes('UPDATE invoices') && sql.includes('RETURNING id, number, status')) return { rowCount: 1, rows: [{ id: ID, number: invoiceRow.number, status: 'sent' }] };
    if (sql.includes('INSERT INTO invoice_attachments')) return { rowCount: 1, rows: [{ id: ID, invoice_id: ID, original_name: 'file.pdf', mime_type: 'application/pdf', size_bytes: 5, uploaded_by: user.id, created_at: new Date(), storage_path: `${COMPANY}/${ID}.pdf` }] };
    if (sql.includes('SELECT id FROM invoices WHERE id = $1 AND company_id = $2')) return { rowCount: invoiceFound ? 1 : 0, rows: invoiceFound ? [{ id: ID }] : [] };
    if (sql.includes('SELECT id, number, status, direction, contact_id')) return { rowCount: invoiceFound ? 1 : 0, rows: invoiceFound ? [{ id: ID, number: invoiceRow.number, status: 'draft', direction: 'vente', contact_id: invoiceRow.contact_id, issue_date: '2026-01-01', due_date: '2027-01-01', notes: '', subtotal: 100, tax_total: 19, total: 119, paid_amount: 0, balance: 119 }] : [] };
    if (sql.includes('SELECT description, quantity, unit_price, tax_rate, line_total, line_tax')) return { rowCount: 1, rows: [{ description: 'Existing service', quantity: '2', unit_price: '50', tax_rate: '19', line_total: '100', line_tax: '19' }] };
    return { rowCount: 1, rows: [] };
  });
}

describe('restored invoice routes', () => {
  beforeEach(() => {
    mocks.query.mockReset(); mocks.sendEmail.mockReset(); mocks.logActivity.mockReset();
    mocks.writeAttachment.mockReset().mockResolvedValue(`${COMPANY}/${ID}.pdf`);
    mocks.removeAttachment.mockReset().mockResolvedValue(undefined);
    mocks.sendEmail.mockResolvedValue(undefined); mocks.logActivity.mockResolvedValue(undefined);
  });

  it('returns 403 to a viewer on every invoice write route', async () => {
    const viewer = USER('viewer'); setupDb(viewer); const auth = { Authorization: `Bearer ${token(viewer)}` };
    const writeRequests = [
      () => request(app).post('/api/invoices').set(auth).send({}),
      () => request(app).post(`/api/invoices/${ID}/reminder`).set(auth).send({}),
      () => request(app).post(`/api/invoices/${ID}/send`).set(auth).send({}),
      () => request(app).post(`/api/invoices/${ID}/resend`).set(auth).send({}),
      () => request(app).post(`/api/invoices/${ID}/attachments`).set(auth).attach('file', Buffer.from('%PDF-test'), 'file.pdf'),
      () => request(app).post(`/api/invoices/${ID}/void-request`).set(auth).send({ reason: 'duplicate invoice' }),
      () => request(app).post(`/api/invoices/${ID}/void-approve`).set(auth).send({ reason: 'duplicate invoice' }),
      () => request(app).post(`/api/invoices/${ID}/void-reject`).set(auth).send({}),
      () => request(app).put(`/api/invoices/${ID}/draft`).set(auth).send({ items: [{ description: 'A', quantity: 1, unitPrice: 1, taxRate: 0 }] }),
      () => request(app).delete(`/api/invoices/${ID}/draft`).set(auth),
      () => request(app).patch(`/api/invoices/${ID}/archive`).set(auth),
      () => request(app).patch(`/api/invoices/${ID}/restore`).set(auth),
    ];
    for (const makeRequest of writeRequests) expect((await makeRequest()).status).toBe(403);
  });

  it.each(['admin', 'accountant'])('%s can use staff invoice-write permissions through real services', async (role) => {
    const user = USER(role); setupDb(user); const auth = { Authorization: `Bearer ${token(user)}` };
    const res = await request(app).post(`/api/invoices/${ID}/void-request`).set(auth).send({ reason: 'duplicate invoice' });
    expect(res.status).toBe(200);
    const reminder = await request(app).post(`/api/invoices/${ID}/reminder`).set(auth).send({});
    expect(reminder.status).toBe(200);
    expect(mocks.query.mock.calls.some(([sql, params]) => sql.includes('WHERE id = $1 AND company_id = $2') && params[1] === COMPANY)).toBe(true);
  });

  it('keeps void approval and rejection admin-only', async () => {
    const accountant = USER('accountant'); setupDb(accountant); const auth = { Authorization: `Bearer ${token(accountant)}` };
    expect((await request(app).post(`/api/invoices/${ID}/void-approve`).set(auth).send({ reason: 'duplicate invoice' })).status).toBe(403);
    expect((await request(app).post(`/api/invoices/${ID}/void-reject`).set(auth).send({})).status).toBe(403);
  });

  it('allows an admin through admin-only void approval', async () => {
    const admin = USER('admin'); setupDb(admin);
    const res = await request(app).post(`/api/invoices/${ID}/void-approve`).set('Authorization', `Bearer ${token(admin)}`).send({ reason: 'duplicate invoice' });
    expect(res.status).toBe(200);
  });

  it.each(['admin', 'accountant'])('%s can archive and restore without changing invoice state', async (role) => {
    const user = USER(role); setupDb(user); const auth = { Authorization: `Bearer ${token(user)}` };
    const archived = await request(app).patch(`/api/invoices/${ID}/archive`).set(auth);
    expect(archived.status).toBe(200);
    expect(archived.body.data).toMatchObject({ archived: true, status: 'sent', balance: 119 });
    const restore = await request(app).patch(`/api/invoices/${ID}/restore`).set(auth);
    expect(restore.status).toBe(200);
    expect(restore.body.data).toMatchObject({ archived: false, status: 'sent', balance: 119 });
    const updates = mocks.query.mock.calls.filter(([sql]) => sql.includes('SET is_archived = $1'));
    expect(updates.map(([, params]) => params)).toEqual([[true, COMPANY, ID], [false, COMPANY, ID]]);
  });

  it('cannot archive or restore an invoice belonging to another company', async () => {
    const admin = USER('admin'); setupDb(admin, { invoiceFound: false });
    const auth = { Authorization: `Bearer ${token(admin)}` };
    expect((await request(app).patch(`/api/invoices/${ID}/archive`).set(auth)).status).toBe(404);
    expect((await request(app).patch(`/api/invoices/${ID}/restore`).set(auth)).status).toBe(404);
    const updates = mocks.query.mock.calls.filter(([sql]) => sql.includes('SET is_archived = $1'));
    expect(updates.map(([, params]) => params[1])).toEqual([COMPANY, COMPANY]);
  });

  it('returns 404 for another company invoice through the real service', async () => {
    const admin = USER('admin'); setupDb(admin, { invoiceFound: false });
    const res = await request(app).get(`/api/invoices/${ID}`).set('Authorization', `Bearer ${token(admin)}`).query({ companyId: OTHER });
    expect(res.status).toBe(404);
    const lookup = mocks.query.mock.calls.find(([sql]) => sql.includes('FROM invoices i'));
    expect(lookup[1]).toEqual([ID, COMPANY]);
  });

  it('returns the complete invoice detail shape while retaining purchase fields', async () => {
    const admin = USER('admin'); setupDb(admin);
    const res = await request(app).get(`/api/invoices/${ID}`).set('Authorization', `Bearer ${token(admin)}`);
    expect(res.status).toBe(200);
    const invoice = res.body.data;
    expect(invoice).toMatchObject({
      supplierReference: 'SUP-88', directionTag: 'SALES', remindersAllowed: true,
      issueDate: '2026-01-01', sentAt: detailRow.sent_at, voidStatus: 'rejected',
      voidRequestedBy: detailRow.void_requested_by, voidRequestedAt: detailRow.void_requested_at,
      voidApprovedBy: detailRow.void_approved_by, voidApprovedAt: detailRow.void_approved_at,
      voidRejectionReason: 'Reviewed', voidedAt: null,
      createdBy: detailRow.created_by, updatedBy: detailRow.updated_by,
      createdAt: detailRow.created_at, updatedAt: detailRow.updated_at,
      contact: { id: invoiceRow.contact_id, type: 'client', name: 'Client Full', postalCode: '16000' },
      company: { id: COMPANY, name: 'Invoice Co', identifier: 'CO-1', taxId: 'TAX-1', logoUrl: '/logo.png' },
      voidRequestedByUser: { id: detailRow.void_requested_by, username: 'Requester', email: 'requester@example.com' },
      voidApprovedByUser: { id: detailRow.void_approved_by, username: 'Approver', email: 'approver@example.com' },
      createdByUser: { id: detailRow.created_by, username: 'Creator', email: 'creator@example.com' },
      items: [], payments: [], activity_logs: [],
    });
    const itemQuery = mocks.query.mock.calls.find(([sql]) => sql.includes('FROM invoice_items ii'));
    const paymentQuery = mocks.query.mock.calls.find(([sql]) => sql.includes('FROM payments'));
    const activityQuery = mocks.query.mock.calls.find(([sql]) => sql.includes('FROM activity_logs'));
    expect(itemQuery[1]).toEqual([ID, COMPANY]);
    expect(paymentQuery[1]).toEqual([ID, COMPANY]);
    expect(activityQuery[1]).toEqual([COMPANY, ID]);
  });

  it('returns saved draft lines through the editor API with editable numeric fields', async () => {
    const admin = USER('admin'); setupDb(admin);
    const res = await request(app).get(`/api/invoices/${ID}/editor`).set('Authorization', `Bearer ${token(admin)}`);
    expect(res.status).toBe(200);
    expect(res.body.data.invoice.items).toEqual([{ description: 'Existing service', quantity: 2, unitPrice: 50, taxRate: 19, lineTotal: 100, lineTax: 19 }]);
  });
});
