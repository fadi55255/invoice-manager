import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ logActivity: vi.fn() }));
vi.mock('../src/modules/activity-logs/activityLog.js', () => ({
  logActivity: mocks.logActivity,
}));

import { processDueReminders } from '../src/jobs/invoiceReminders.job.js';

function makeMockDb(invoices) {
  const inserted = new Set();
  const statuses = new Map();

  return {
    inserted,
    statuses,
    async query(sql, params = []) {
      if (sql.includes('FROM invoices i')) {
        return { rows: invoices };
      }
      if (sql.includes('INSERT INTO reminders')) {
        const key = `${params[1]}:${params[2]}`;
        if (inserted.has(key)) return { rows: [] };
        inserted.add(key);
        const id = `rem-${inserted.size}`;
        statuses.set(id, { period: params[2], status: 'pending' });
        return { rows: [{ id, company_id: params[0], invoice_id: params[1] }] };
      }
      if (sql.includes("SET status = 'sent'")) {
        statuses.set(params[0], { ...statuses.get(params[0]), status: 'sent' });
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes("SET status = 'skipped'")) {
        statuses.set(params[0], { ...statuses.get(params[0]), status: 'skipped' });
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

describe('reminders before/after due date and duplicate prevention (Task 33)', () => {
  beforeEach(() => {
    mocks.logActivity.mockReset();
  });

  const baseInvoice = {
    id: 'inv-1',
    company_id: 'comp-1',
    number: 'FAC-2026-0001',
    direction: 'vente',
    status: 'sent',
    due_date: '2026-12-20',
    balance: 2000,
    contact_name: 'SARL Atlas',
    contact_email: 'billing@atlas.dz',
    company_name: 'Ma Société',
  };

  it('sends preventive reminder 3 days before due date', async () => {
    const db = makeMockDb([baseInvoice]);
    const emailSender = vi.fn().mockResolvedValue({ messageId: 'm1' });

    const count = await processDueReminders({
      db,
      emailSender,
      referenceDate: '2026-12-17',
    });

    expect(count).toBe(1);
    expect(emailSender).toHaveBeenCalledTimes(1);
    expect([...db.inserted]).toEqual(['inv-1:before_3d']);
  });

  it('sends overdue reminders after due date (D+3, D+7, D+15)', async () => {
    const db = makeMockDb([{ ...baseInvoice, status: 'overdue' }]);
    const emailSender = vi.fn().mockResolvedValue({ messageId: 'm2' });

    expect(await processDueReminders({ db, emailSender, referenceDate: '2026-12-23' })).toBe(1);
    expect(await processDueReminders({ db, emailSender, referenceDate: '2026-12-27' })).toBe(1);
    expect(await processDueReminders({ db, emailSender, referenceDate: '2027-01-04' })).toBe(1);
    expect(emailSender).toHaveBeenCalledTimes(3);
  });

  it('prevents duplicate reminders for the same invoice and period', async () => {
    const db = makeMockDb([baseInvoice]);
    const emailSender = vi.fn().mockResolvedValue({ messageId: 'm3' });

    const first = await processDueReminders({ db, emailSender, referenceDate: '2026-12-23' });
    const second = await processDueReminders({ db, emailSender, referenceDate: '2026-12-23' });

    expect(first).toBe(1);
    expect(second).toBe(0);
    expect(emailSender).toHaveBeenCalledTimes(1);
  });
});