import { describe, expect, it } from 'vitest';
import {
  getDueReminderPeriod,
  isInvoiceEligibleForReminder,
  REMINDER_SCHEDULE,
} from '../src/modules/reminders/reminder.rules.js';

describe('reminder rules (Task 9)', () => {
  it('defines the exact schedule offsets', () => {
    expect(REMINDER_SCHEDULE.map((r) => [r.period, r.offsetDays])).toEqual([
      ['before_3d', -3],
      ['on_due', 0],
      ['after_3d', 3],
      ['after_7d', 7],
      ['after_15d', 15],
    ]);
  });

  it('returns the right period for valid Date objects and ISO strings', () => {
    expect(getDueReminderPeriod('2026-12-20', '2026-12-17')?.period).toBe('before_3d');
    expect(getDueReminderPeriod('2026-12-20', '2026-12-20')?.period).toBe('on_due');
    expect(getDueReminderPeriod('2026-12-20', '2026-12-23')?.period).toBe('after_3d');
    expect(getDueReminderPeriod('2026-12-20', '2026-12-27')?.period).toBe('after_7d');
    expect(getDueReminderPeriod('2026-12-20', '2027-01-04')?.period).toBe('after_15d');
  });

  it('returns null for invalid dates or off-schedule days', () => {
    expect(getDueReminderPeriod('invalid', '2026-12-20')).toBeNull();
    expect(getDueReminderPeriod('2026-12-20', '2026-12-19')).toBeNull();
    expect(getDueReminderPeriod('2026-12-20', '2026-12-22')).toBeNull();
  });

  it('checks invoice eligibility accurately', () => {
    expect(isInvoiceEligibleForReminder(null)).toBe(false);
    expect(isInvoiceEligibleForReminder({ direction: 'achat', status: 'sent', balance: 500 })).toBe(false);
    expect(isInvoiceEligibleForReminder({ direction: 'vente', status: 'draft', balance: 500 })).toBe(false);
    expect(isInvoiceEligibleForReminder({ direction: 'vente', status: 'paid', balance: 0 })).toBe(false);
    expect(isInvoiceEligibleForReminder({ direction: 'vente', status: 'void', balance: 500 })).toBe(false);
    expect(isInvoiceEligibleForReminder({ direction: 'vente', status: 'sent', balance: 0 })).toBe(false);
    expect(isInvoiceEligibleForReminder({ direction: 'vente', status: 'sent', balance: 100 })).toBe(true);
    expect(isInvoiceEligibleForReminder({ direction: 'vente', status: 'partially_paid', balance: 50 })).toBe(true);
    expect(isInvoiceEligibleForReminder({ direction: 'vente', status: 'overdue', balance: 50 })).toBe(true);
  });
});