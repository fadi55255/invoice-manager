export const REMINDER_SCHEDULE = [
  {
    period: 'before_3d',
    offsetDays: -3,
    labelFr: 'Rappel préventif',
  },
  {
    period: 'on_due',
    offsetDays: 0,
    labelFr: "Jour d'échéance",
  },
  {
    period: 'after_3d',
    offsetDays: 3,
    labelFr: 'Relance de retard',
  },
  {
    period: 'after_7d',
    offsetDays: 7,
    labelFr: 'Relance de retard',
  },
  {
    period: 'after_15d',
    offsetDays: 15,
    labelFr: 'Relance de retard',
  },
];

function toUtcDate(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return Date.UTC(
      value.getFullYear(),
      value.getMonth(),
      value.getDate()
    );
  }

  const text = String(value ?? '').slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;

  return Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3])
  );
}

export function getDueReminderPeriod(dueDate, referenceDate) {
  const dueTime = toUtcDate(dueDate);
  const referenceTime = toUtcDate(referenceDate);
  if (dueTime === null || referenceTime === null) return null;

  const offsetDays = Math.round(
    (referenceTime - dueTime) / (24 * 60 * 60 * 1000)
  );

  return (
    REMINDER_SCHEDULE.find(
      (reminder) => reminder.offsetDays === offsetDays
    ) ?? null
  );
}

export function isInvoiceEligibleForReminder(invoice) {
  if (!invoice || invoice.direction !== 'vente') return false;
  if (['draft', 'paid', 'void'].includes(invoice.status)) return false;
  if (!['sent', 'partially_paid', 'overdue'].includes(invoice.status)) {
    return false;
  }
  return Number(invoice.balance) > 0;
}
