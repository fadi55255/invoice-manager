import { query } from '../../config/pool.js';

export async function listRemindersByInvoice({ companyId, invoiceId }) {
  const result = await query(
    `SELECT
       id,
       company_id,
       invoice_id,
       reminder_period,
       offset_days,
       scheduled_for,
       sent_at,
       recipient_email,
       status,
       error_message,
       created_at
     FROM reminders
     WHERE company_id = $1
       AND invoice_id = $2
     ORDER BY COALESCE(sent_at, created_at) DESC, created_at DESC`,
    [companyId, invoiceId]
  );
  return result.rows;
}

export async function getLastSentReminderDate({ companyId, invoiceId }) {
  const result = await query(
    `SELECT sent_at
     FROM reminders
     WHERE company_id = $1
       AND invoice_id = $2
       AND status = 'sent'
       AND sent_at IS NOT NULL
     ORDER BY sent_at DESC
     LIMIT 1`,
    [companyId, invoiceId]
  );
  return result.rows[0]?.sent_at ?? null;
}

export async function findInvoiceForReminder({ companyId, invoiceId }) {
  const result = await query(
    `SELECT
       i.id,
       i.company_id,
       i.number,
       i.direction,
       i.status,
       i.due_date,
       i.balance,
       c.name AS contact_name,
       c.email AS contact_email,
       co.name AS company_name
     FROM invoices i
     JOIN contacts c
       ON c.company_id = i.company_id
      AND c.id = i.contact_id
     JOIN companies co
       ON co.id = i.company_id
     WHERE i.company_id = $1
       AND i.id = $2`,
    [companyId, invoiceId]
  );
  return result.rows[0] ?? null;
}

export async function createManualReminderLog({
  companyId,
  invoiceId,
  recipientEmail,
  status = 'pending',
  errorMessage = null,
}) {
  const uniquePeriod = `manual_${Date.now()}`;
  const result = await query(
    `INSERT INTO reminders (
       company_id,
       invoice_id,
       reminder_period,
       offset_days,
       scheduled_for,
       recipient_email,
       status,
       error_message,
       sent_at
     )
     VALUES (
       $1,
       $2,
       $3,
       0,
       CURRENT_DATE,
       $4,
       $5::varchar,
       $6,
       CASE WHEN $5::varchar = 'sent' THEN NOW() ELSE NULL END
     )
     RETURNING
       id,
       company_id,
       invoice_id,
       reminder_period,
       offset_days,
       scheduled_for,
       sent_at,
       recipient_email,
       status,
       error_message,
       created_at`,
    [companyId, invoiceId, uniquePeriod, recipientEmail, status, errorMessage]
  );
  return result.rows[0];
}