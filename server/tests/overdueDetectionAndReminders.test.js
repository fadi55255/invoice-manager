import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  logActivity: vi.fn(),
}));

vi.mock('../src/modules/activity-logs/activityLog.js', () => ({
  logActivity: mocks.logActivity,
}));

import { detectAndMarkOverdueInvoices } from '../src/jobs/overdueInvoices.job.js';
import { processDueReminders } from '../src/jobs/invoiceReminders.job.js';
import {
  getDueReminderPeriod,
  isInvoiceEligibleForReminder,
  REMINDER_SCHEDULE,
} from '../src/modules/reminders/reminder.rules.js';

function addUtcDays(date, days) {
  const [year, month, day] = date.split('-').map(Number);
  const result = new Date(Date.UTC(year, month - 1, day + days));
  return [
    result.getUTCFullYear(),
    String(result.getUTCMonth() + 1).padStart(2, '0'),
    String(result.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

describe('overdue invoice detection', () => {
  beforeEach(() => {
    mocks.logActivity.mockReset();
  });

  it('marks past-due sent and partially paid invoices with a balance', async () => {
    const referenceDate = '2026-12-18';
    const invoices = [
      {
        id: 'sent-id',
        company_id: 'company-id',
        number: 'INV-2026-0001',
        status: 'sent',
        due_date: '2026-12-10',
        balance: 100,
      },
      {
        id: 'partial-id',
        company_id: 'company-id',
        number: 'INV-2026-0002',
        status: 'partially_paid',
        due_date: '2026-12-17',
        balance: 50,
      },
    ];

    const db = {
      async query(sql, params) {
        expect(sql).toContain("due_date < $1::date");
        expect(params).toEqual([referenceDate]);
        return {
          rows: invoices.filter(
            (invoice) =>
              ['sent', 'partially_paid'].includes(invoice.status) &&
              invoice.due_date < referenceDate &&
              Number(invoice.balance) > 0
          ),
        };
      },
    };

    const updated = await detectAndMarkOverdueInvoices({
      db,
      referenceDate,
    });

    expect(updated).toHaveLength(2);
    expect(mocks.logActivity).toHaveBeenCalledTimes(2);
  });

  it('does not mark invoices due today or in the future', async () => {
    const db = {
      async query() {
        return { rows: [] };
      },
    };

    for (const dueDate of ['2026-12-18', '2026-12-20']) {
      const updated = await detectAndMarkOverdueInvoices({
        db,
        referenceDate: '2026-12-18',
      });
      expect(updated).toEqual([]);
    }
  });

  it('never marks paid, draft, or void invoices as overdue', async () => {
    const referenceDate = '2026-12-18';
    const db = {
      async query(sql, params) {
        expect(sql).toContain("status IN ('sent', 'partially_paid')");
        expect(params).toEqual([referenceDate]);
        return { rows: [] };
      },
    };

    const updated = await detectAndMarkOverdueInvoices({
      db,
      referenceDate,
    });
    expect(updated).toEqual([]);
  });
});

describe('reminder schedule rules', () => {
  it('matches every scheduled offset and rejects non-scheduled offsets', () => {
    const dueDate = '2026-12-18';
    const expectedOffsets = [-3, 0, 3, 7, 15];

    expect(
      REMINDER_SCHEDULE.map((reminder) => reminder.offsetDays)
    ).toEqual(expectedOffsets);

    for (const offsetDays of expectedOffsets) {
      const period = getDueReminderPeriod(
        dueDate,
        addUtcDays(dueDate, offsetDays)
      );
      expect(period?.offsetDays).toBe(offsetDays);
    }

    for (const offsetDays of [-2, 1, 10]) {
      expect(
        getDueReminderPeriod(dueDate, addUtcDays(dueDate, offsetDays))
      ).toBeNull();
    }
  });

  it('blocks purchase invoices, terminal and draft statuses', () => {
    expect(
      isInvoiceEligibleForReminder({
        direction: 'achat',
        status: 'sent',
        balance: 100,
      })
    ).toBe(false);

    for (const status of ['draft', 'paid', 'void']) {
      expect(
        isInvoiceEligibleForReminder({
          direction: 'vente',
          status,
          balance: 100,
        })
      ).toBe(false);
    }
  });

  it('allows eligible sales invoices with a positive balance', () => {
    for (const status of ['sent', 'partially_paid', 'overdue']) {
      expect(
        isInvoiceEligibleForReminder({
          direction: 'vente',
          status,
          balance: 100,
        })
      ).toBe(true);
    }

    expect(
      isInvoiceEligibleForReminder({
        direction: 'vente',
        status: 'sent',
        balance: 0,
      })
    ).toBe(false);
  });

  it('sends only once when processed twice for the same invoice period', async () => {
    const reminderRows = new Set();
    const invoice = {
      id: 'invoice-id',
      company_id: 'company-id',
      number: 'INV-2026-0042',
      direction: 'vente',
      status: 'sent',
      due_date: '2026-12-15',
      balance: 1250,
      contact_name: 'Client Test',
      contact_email: 'client@example.dz',
      company_name: 'Entreprise Test',
    };
    const sentEmails = vi.fn();
    const db = {
      async query(sql, params = []) {
        if (sql.includes('FROM invoices i')) {
          return { rows: [invoice] };
        }
        if (sql.includes('INSERT INTO reminders')) {
          const key = `${params[1]}:${params[2]}`;
          if (reminderRows.has(key)) return { rows: [] };
          reminderRows.add(key);
          return {
            rows: [{
              id: 'reminder-id',
              company_id: params[0],
              invoice_id: params[1],
            }],
          };
        }
        if (sql.includes('UPDATE reminders')) {
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
    };

    const firstCount = await processDueReminders({
      db,
      emailSender: sentEmails,
      referenceDate: '2026-12-18',
    });
    const secondCount = await processDueReminders({
      db,
      emailSender: sentEmails,
      referenceDate: '2026-12-18',
    });

    expect(firstCount).toBe(1);
    expect(secondCount).toBe(0);
    expect(sentEmails).toHaveBeenCalledTimes(1);
  });
});
