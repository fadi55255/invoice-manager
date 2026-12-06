import cron from 'node-cron';
import { query } from '../config/pool.js';
import { logActivity } from '../modules/activity-logs/activityLog.js';

export async function runOverdueInvoicesJob() {
  const result = await query(
    `UPDATE invoices
     SET status = 'overdue', updated_at = NOW()
     WHERE status IN ('sent', 'partially_paid')
       AND due_date < CURRENT_DATE
       AND balance > 0
     RETURNING id, company_id, number`
  );

  for (const invoice of result.rows) {
    await logActivity({
      entityType: 'invoice',
      entityId: invoice.id,
      action: 'marked_overdue',
      companyId: invoice.company_id,
      metadata: { number: invoice.number, source: 'daily_overdue_job' },
    });
  }

  return result.rowCount ?? 0;
}

export function startOverdueInvoicesJob() {
  cron.schedule('5 0 * * *', () => {
    runOverdueInvoicesJob().catch((error) => {
      console.error('Échec de la synchronisation des factures échues:', error);
    });
  });

  runOverdueInvoicesJob().catch((error) => {
    console.error('Échec initial de la synchronisation des factures échues:', error);
  });
}
