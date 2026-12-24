import { INVOICE_STATUS_METADATA } from '../../shared/invoiceStatuses.js';
import { AppError } from '../../shared/errors.js';
import { invoicesRepository } from './invoices.repository.js';
import { validateInvoice } from './invoice.validation.js';
import { computeInvoice } from './invoice.calculations.js';
import { logActivity } from '../activity-logs/activityLog.js';
import { generateInvoicePdf } from '../../shared/pdf/pdf.service.js';
import { sendEmail, pdfAttachment } from '../../shared/email/email.service.js';
import { buildInvoiceEmail, buildReminderEmail } from '../../shared/email/email.templates.js';
import { createManualReminderLog } from '../reminders/reminders.repository.js';
import { resendInvoiceSchema } from './invoices.schema.js';

export const invoicesService = {
  async setInvoiceArchived(companyId, id, archived, user) {
    await invoicesRepository.setArchived(companyId, id, archived);
    await logActivity({
      entityType: 'invoice',
      entityId: id,
      action: archived ? 'archived' : 'restored',
      actor: user,
      metadata: {},
    });
    return invoicesRepository.findByIdWithDetails(companyId, id);
  },

  async getSentInvoicePdf(companyId, id) {
    const invoice = await invoicesRepository.findByIdWithDetails(companyId, id);
    if (!invoice) throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
    if (invoice.status === 'void') {
      throw new AppError(400, 'Le PDF n’est pas disponible pour une facture annulée.', 'PDF_NOT_AVAILABLE');
    }
    return generateInvoicePdf(id, companyId);
  },

  async resendInvoice(companyId, id, body, user) {
    const parsed = resendInvoiceSchema.parse(body || {});
    const invoice = await invoicesRepository.findByIdWithDetails(companyId, id);
    if (!invoice) throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
    if (invoice.direction === 'achat' || ['draft', 'void'].includes(invoice.status)) {
      throw new AppError(400, 'Cette facture ne peut pas être renvoyée.', 'INVOICE_NOT_SENT');
    }
    const recipient = parsed.to || invoice.contactEmail?.trim();
    if (!recipient) throw new AppError(400, 'Le client ne possède pas d’adresse e-mail.', 'CUSTOMER_EMAIL_MISSING');
    const { buffer, filename } = await generateInvoicePdf(id, companyId);
    const { subject, html, text } = buildInvoiceEmail({ customerName: invoice.contact?.name || invoice.contactName, invoiceNumber: invoice.number, issueDate: invoice.issueDate, dueDate: invoice.dueDate, total: invoice.total, companyName: invoice.company?.name || process.env.COMPANY_NAME || 'Ma Société', message: parsed.message || '' });
    try {
      await sendEmail({ to: recipient, subject, html, text, attachments: [pdfAttachment(filename, buffer)] });
    } catch (error) {
      if (error?.code === 'EMAIL_NOT_CONFIGURED') {
        throw new AppError(502, "L'envoi de l'e-mail a échoué. Vérifiez la configuration SMTP.", 'EMAIL_SEND_FAILED');
      }
      throw error;
    }
    await logActivity({ entityType: 'invoice', entityId: id, action: 'resent', actor: user, companyId, metadata: { number: invoice.number, to: recipient } });
    return { invoiceId: id, invoiceNumber: invoice.number, to: recipient };
  },
  async createInvoice(body, user) {
    const { errors, isValid } = validateInvoice(body);
    if (!isValid) {
      throw new AppError(400, 'Certains champs sont invalides.', 'VALIDATION_ERROR', errors);
    }

    const { subtotal, tax, total } = computeInvoice(body.items);
    const supplierReference =
      body.direction === 'achat' ? String(body.supplierReference || '').trim() : null;

    const created = await invoicesRepository.createDraft(
      user.company_id,
      {
        ...body,
        supplierReference,
        notes: (body.notes || '').trim(),
        subtotal,
        tax,
        total,
      },
      user.id
    );
    if (!created) {
      throw new AppError(400, 'Certains champs sont invalides.', 'VALIDATION_ERROR', {
        contactId: 'Contact introuvable ou inadapté.',
      });
    }

    await logActivity({
      entityType: 'invoice',
      entityId: created.id,
      action: 'created',
      actor: user,
      metadata: {
        number: created.number,
        direction: body.direction,
        supplierReference,
        total,
      },
    });

    return invoicesRepository.findByIdWithDetails(user.company_id, created.id);
  },

  async sendReminder(companyId, invoiceId, user) {
    const invoice = await invoicesRepository.findByIdWithDetails(companyId, invoiceId);
    if (!invoice) {
      throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
    }
    if (invoice.direction === 'achat') {
      throw new AppError(
        400,
        'Les rappels de paiement ne sont pas autorisés pour les factures d’achat.',
        'PURCHASE_REMINDERS_NOT_ALLOWED'
      );
    }

    if (!['sent', 'partially_paid', 'overdue'].includes(invoice.status) || Number(invoice.balance) <= 0) {
      throw new AppError(400, 'Cette facture ne peut pas recevoir de rappel.', 'INVOICE_NOT_ELIGIBLE_FOR_REMINDER');
    }
    if (!invoice.contactEmail) throw new AppError(400, 'Le contact associé ne possède pas d’adresse e-mail.', 'MISSING_CONTACT_EMAIL');
    const reminder = buildReminderEmail({ customerName: invoice.contact?.name || invoice.contactName, invoiceNumber: invoice.number, dueDate: invoice.dueDate, balance: invoice.balance, companyName: invoice.company?.name || process.env.COMPANY_NAME || 'Ma Société', reminderPeriod: 'manual' });
    await sendEmail({ to: invoice.contactEmail, ...reminder });
    const reminderLog = await createManualReminderLog({ companyId, invoiceId, recipientEmail: invoice.contactEmail, status: 'sent' });

    await logActivity({
      entityType: 'invoice',
      entityId: invoice.id,
      action: 'reminder_sent',
      actor: user,
      metadata: { number: invoice.number, source: 'manual' },
    });

    return { invoiceId: invoice.id, number: invoice.number, reminded: true, lastReminderAt: reminderLog?.sent_at || new Date().toISOString() };
  },

  async sendInvoice(companyId, id, user) {
    const result = await invoicesRepository.sendInvoice(companyId, id, user.id, async (inv) => {
      const { buffer, filename } = await generateInvoicePdf(id, companyId);
      const { subject, html, text } = buildInvoiceEmail({ customerName: inv.customerName, invoiceNumber: inv.number, issueDate: inv.issueDate, dueDate: inv.dueDate, total: inv.total, companyName: process.env.COMPANY_NAME || 'Ma Société' });
      await sendEmail({ to: inv.customerEmail, subject, html, text, attachments: [pdfAttachment(filename, buffer)] });
    });
    const errors = { not_found: [404, 'Facture introuvable.', 'INVOICE_NOT_FOUND'], not_sales: [400, 'Seules les factures de vente peuvent être envoyées par e-mail.', 'INVOICE_NOT_SALES'], invalid_email: [400, 'Le client n’a pas d’adresse e-mail valide.', 'CONTACT_EMAIL_INVALID'], status: [400, 'Seule une facture brouillon peut être envoyée.', 'INVALID_STATUS_TRANSITION'], void: [400, 'Impossible d’envoyer une facture annulée.', 'INVOICE_VOID'], pending: [409, 'Cette facture fait l’objet d’une demande d’annulation en attente.', 'VOID_REQUEST_PENDING'] };
    if (errors[result.kind]) { const [status, message, code] = errors[result.kind]; throw new AppError(status, message, code); }
    await logActivity({ entityType: 'invoice', entityId: id, action: 'sent', actor: user, metadata: { number: result.invoice.number, status: result.invoice.status, to: result.to, total: result.total } });
    return invoicesRepository.findByIdWithDetails(companyId, id);
  },

  async requestVoid(companyId, id, user, reason) {
    await invoicesRepository.requestVoid(companyId, id, user.id, reason);
    await logActivity({ entityType: 'invoice', entityId: id, action: 'void_requested', actor: user, metadata: { reason } });
    return invoicesRepository.findByIdWithDetails(companyId, id);
  },
  async approveVoid(companyId, id, user, reason) {
    await invoicesRepository.approveVoid(companyId, id, user.id, reason);
    await logActivity({ entityType: 'invoice', entityId: id, action: 'voided', actor: user, metadata: { reason: reason || null } });
    return invoicesRepository.findByIdWithDetails(companyId, id);
  },
  async rejectVoid(companyId, id, user, reason) {
    await invoicesRepository.rejectVoid(companyId, id, user.id, reason);
    await logActivity({ entityType: 'invoice', entityId: id, action: 'void_rejected', actor: user, metadata: { rejectionReason: reason?.trim() || null } });
    return invoicesRepository.findByIdWithDetails(companyId, id);
  },

  async listInvoices(companyId, filters) {
    await invoicesRepository.syncOverdueStatuses(companyId);
    return invoicesRepository.list({ ...filters, companyId });
  },

  async getInvoiceById(companyId, id) {
    await invoicesRepository.syncOverdueStatuses(companyId);
    const invoice = await invoicesRepository.findByIdWithDetails(companyId, id);
    if (!invoice) {
      throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
    }
    return invoice;
  },

  getStatusesMetadata() {
    return Object.values(INVOICE_STATUS_METADATA);
  },

  buildCsvExport(invoices) {
    const headers = [
      'N° facture',
      'Réf. fournisseur',
      'Contact',
      'E-mail',
      'Catégorie',
      'Date de création',
      'Échéance',
      'Total (DA)',
      'Payé (DA)',
      'Solde (DA)',
      'Statut',
    ];

    const rows = invoices.map((inv) => [
      inv.number,
      inv.supplierReference || '',
      inv.contactName,
      inv.contactEmail,
      inv.category === 'achat' ? 'Achat' : 'Vente',
      inv.createdAt,
      inv.dueDate,
      Number(inv.total ?? 0).toFixed(2).replace('.', ','),
      Number(inv.paidAmount ?? 0).toFixed(2).replace('.', ','),
      Number(inv.balance ?? 0).toFixed(2).replace('.', ','),
      inv.statusLabel,
    ]);

    return (
      '\uFEFF' +
      [headers, ...rows]
        .map((row) =>
          row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(';')
        )
        .join('\n')
    );
  },
};
