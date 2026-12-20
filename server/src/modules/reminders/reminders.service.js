import { AppError } from '../../shared/errors.js';
import { sendEmail } from '../../shared/email/email.service.js';
import { buildReminderEmail } from '../../shared/email/email.templates.js';
import { logActivity } from '../activity-logs/activityLog.js';
import { isInvoiceEligibleForReminder } from './reminder.rules.js';
import {
  createManualReminderLog,
  findInvoiceForReminder,
  getLastSentReminderDate,
  listRemindersByInvoice,
} from './reminders.repository.js';

export async function getInvoiceReminderLog({ companyId, invoiceId }) {
  const invoice = await findInvoiceForReminder({ companyId, invoiceId });
  if (!invoice) {
    throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
  }

  const [reminders, lastReminderAt] = await Promise.all([
    listRemindersByInvoice({ companyId, invoiceId }),
    getLastSentReminderDate({ companyId, invoiceId }),
  ]);

  return { reminders, lastReminderAt };
}

export async function sendManualReminder({
  companyId,
  invoiceId,
  userId,
  message = '',
  emailSender = sendEmail,
}) {
  const invoice = await findInvoiceForReminder({ companyId, invoiceId });
  if (!invoice) {
    throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
  }

  if (!isInvoiceEligibleForReminder(invoice)) {
    throw new AppError(
      400,
      'Cette facture ne peut pas recevoir de rappel.',
      'INVOICE_NOT_ELIGIBLE_FOR_REMINDER'
    );
  }

  if (!invoice.contact_email) {
    await createManualReminderLog({
      companyId,
      invoiceId,
      recipientEmail: null,
      status: 'skipped',
      errorMessage: 'Adresse e-mail du contact manquante.',
    });
    throw new AppError(
      400,
      "Le contact associé ne possède pas d'adresse e-mail.",
      'MISSING_CONTACT_EMAIL'
    );
  }

  const email = buildReminderEmail({
    customerName: invoice.contact_name || 'Cher client',
    invoiceNumber: invoice.number,
    dueDate: invoice.due_date,
    balance: invoice.balance,
    companyName: invoice.company_name || 'Votre entreprise',
    reminderPeriod: 'manual',
    message,
  });

  try {
    await emailSender({
      to: invoice.contact_email,
      subject: email.subject,
      html: email.html,
      text: email.text,
    });

    const reminder = await createManualReminderLog({
      companyId,
      invoiceId,
      recipientEmail: invoice.contact_email,
      status: 'sent',
    });

    await logActivity({
      entityType: 'invoice',
      entityId: invoice.id,
      action: 'reminder_sent',
      userId,
      companyId,
      metadata: {
        number: invoice.number,
        reminderPeriod: reminder.reminder_period,
        source: 'manual',
      },
    });

    return {
      reminder,
      lastReminderAt: reminder.sent_at,
    };
  } catch (error) {
    await createManualReminderLog({
      companyId,
      invoiceId,
      recipientEmail: invoice.contact_email,
      status: 'failed',
      errorMessage: error?.message || "Échec de l'envoi de l'e-mail.",
    });
    throw error;
  }
}