import cron from 'node-cron';
import { query } from '../config/pool.js';
import { logActivity } from '../modules/activity-logs/activityLog.js';

function toReferenceDate(referenceDate) {
  if (typeof referenceDate === 'string') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(referenceDate)) {
      throw new Error('referenceDate doit etre au format YYYY-MM-DD.');
    }
    return referenceDate;
  }

  if (referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime())) {
    const year = referenceDate.getFullYear();
    const month = String(referenceDate.getMonth() + 1).padStart(2, '0');
    const day = String(referenceDate.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export async function detectAndMarkOverdueInvoices({
  db,
  referenceDate,
} = {}) {
  const currentDate = toReferenceDate(referenceDate);
  const dbQuery = db?.query
    ? db.query.bind(db)
    : db;
  const executeQuery = typeof dbQuery === 'function' ? dbQuery : query;

  const result = await executeQuery(
    `UPDATE invoices
     SET status = 'overdue', updated_at = NOW()
     WHERE status IN ('sent', 'partially_paid')
       AND due_date < $1::date
       AND balance > 0
     RETURNING id, company_id, number, due_date, balance`,
    [currentDate]
  );

  for (const invoice of result.rows) {
    try {
      await logActivity({
        entityType: 'invoice',
        entityId: invoice.id,
        action: 'marked_overdue',
        companyId: invoice.company_id,
        metadata: { number: invoice.number, source: 'daily_overdue_job' },
      });
    } catch (error) {
      console.warn(
        `Journalisation de la facture echue ${invoice.number} impossible:`,
        error?.message || error
      );
    }
  }

  return result.rows;
}

export async function runOverdueInvoicesJob() {
  const invoices = await detectAndMarkOverdueInvoices();
  return invoices.length;
}

let overdueInvoicesTask = null;
let overdueStartupRunStarted = false;

export function startOverdueInvoicesJob() {
  if (!overdueInvoicesTask) {
    overdueInvoicesTask = cron.schedule('5 0 * * *', () => {
      runOverdueInvoicesJob().catch((error) => {
        console.error('Échec de la synchronisation des factures échues:', error);
      });
    });
  }

  if (!overdueStartupRunStarted) {
    overdueStartupRunStarted = true;
    runOverdueInvoicesJob().catch((error) => {
      console.error('Échec initial de la synchronisation des factures échues:', error);
    });
  }
}
