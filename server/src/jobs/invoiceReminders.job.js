import cron from 'node-cron';
import { query } from '../config/pool.js';
import { sendEmail } from '../shared/email/email.service.js';
import { logActivity } from '../modules/activity-logs/activityLog.js';
import {
  getDueReminderPeriod,
  isInvoiceEligibleForReminder,
} from '../modules/reminders/reminder.rules.js';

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

function formatDate(value) {
  const text = String(value ?? '').slice(0, 10);
  const [year, month, day] = text.split('-');
  return year && month && day ? `${day}/${month}/${year}` : '';
}

function formatAmount(value) {
  return `${new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value)).replace(/[\u202f\u00a0]/g, ' ')} DA`;
}

function buildReminderEmail(invoice) {
  const companyName = invoice.company_name || 'Votre entreprise';
  const contactName = invoice.contact_name || 'Cher client';
  const subject = `Relance de facture ${invoice.number} - ${companyName}`;
  const dueDate = formatDate(invoice.due_date);
  const balance = formatAmount(invoice.balance);

  const text = [
    `Bonjour ${contactName},`,
    '',
    `Nous vous rappelons que la facture ${invoice.number} arrive ou est arrivée à échéance.`,
    `Date d'échéance : ${dueDate}`,
    `Solde restant dû : ${balance}`,
    '',
    'Merci de procéder au règlement dans les meilleurs délais.',
    '',
    'Cordialement,',
    companyName,
  ].join('\n');

  return {
    subject,
    text,
    html: [
      '<div style="font-family:Arial,sans-serif;color:#1f2937">',
      `<p>Bonjour ${contactName},</p>`,
      `<p>Nous vous rappelons que la facture <strong>${invoice.number}</strong> arrive ou est arrivée à échéance.</p>`,
      `<p>Date d'échéance : <strong>${dueDate}</strong><br>`,
      `Solde restant dû : <strong>${balance}</strong></p>`,
      '<p>Merci de procéder au règlement dans les meilleurs délais.</p>',
      `<p>Cordialement,<br>${companyName}</p>`,
      '</div>',
    ].join(''),
  };
}

export async function processDueReminders({
  db,
  emailSender,
  referenceDate,
} = {}) {
  const currentDate = toReferenceDate(referenceDate);
  const dbQuery = db?.query ? db.query.bind(db) : db;
  const executeQuery =
    typeof dbQuery === 'function' ? dbQuery : query;
  const sender = emailSender ?? sendEmail;

  const result = await executeQuery(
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
       co.name AS company_name,
       co.email AS company_email
     FROM invoices i
     JOIN contacts c
       ON c.company_id = i.company_id
      AND c.id = i.contact_id
     JOIN companies co
       ON co.id = i.company_id
     WHERE i.direction = 'vente'
       AND i.status IN ('sent', 'partially_paid', 'overdue')
       AND i.balance > 0`,
    []
  );

  let sentCount = 0;

  for (const invoice of result.rows) {
    if (!isInvoiceEligibleForReminder(invoice)) continue;

    const reminderPeriod = getDueReminderPeriod(
      invoice.due_date,
      currentDate
    );
    if (!reminderPeriod) continue;

    const insertResult = await executeQuery(
      `INSERT INTO reminders (
         company_id,
         invoice_id,
         reminder_period,
         offset_days,
         scheduled_for,
         recipient_email,
         status
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'pending')
       ON CONFLICT (invoice_id, reminder_period) DO NOTHING
       RETURNING id, company_id, invoice_id`,
      [
        invoice.company_id,
        invoice.id,
        reminderPeriod.period,
        reminderPeriod.offsetDays,
        currentDate,
        invoice.contact_email || null,
      ]
    );

    if (insertResult.rows.length === 0) continue;
    const reminder = insertResult.rows[0];

    if (!invoice.contact_email) {
      await executeQuery(
        `UPDATE reminders
         SET status = 'skipped',
             recipient_email = NULL,
             error_message = 'Adresse e-mail du contact manquante.'
         WHERE id = $1`,
        [reminder.id]
      );
      continue;
    }

    try {
      const email = buildReminderEmail(invoice);
      await sender({
        to: invoice.contact_email,
        subject: email.subject,
        text: email.text,
        html: email.html,
      });

      await executeQuery(
        `UPDATE reminders
         SET status = 'sent',
             sent_at = NOW(),
             recipient_email = $2,
             error_message = NULL
         WHERE id = $1`,
        [reminder.id, invoice.contact_email]
      );

      await logActivity({
        entityType: 'invoice',
        entityId: invoice.id,
        action: 'reminder_sent',
        companyId: invoice.company_id,
        metadata: {
          number: invoice.number,
          reminderPeriod: reminderPeriod.period,
          offsetDays: reminderPeriod.offsetDays,
          source: 'daily_reminder_job',
        },
      });
      sentCount += 1;
    } catch (error) {
      await executeQuery(
        `UPDATE reminders
         SET status = 'failed',
             recipient_email = $2,
             error_message = $3
         WHERE id = $1`,
        [
          reminder.id,
          invoice.contact_email,
          error?.message || "Échec de l'envoi de l'e-mail.",
        ]
      );
      console.error(
        `Échec du rappel pour la facture ${invoice.number}:`,
        error?.message || error
      );
    }
  }

  return sentCount;
}

let invoiceRemindersTask = null;
let invoiceRemindersStartupRunStarted = false;

export function startInvoiceRemindersJob() {
  if (!invoiceRemindersTask) {
    invoiceRemindersTask = cron.schedule('0 8 * * *', () => {
      processDueReminders().catch((error) => {
        console.error('Échec du traitement des rappels de factures:', error);
      });
    });
  }

  if (!invoiceRemindersStartupRunStarted) {
    invoiceRemindersStartupRunStarted = true;
    processDueReminders().catch((error) => {
      console.error('Échec initial du traitement des rappels:', error);
    });
  }
}
