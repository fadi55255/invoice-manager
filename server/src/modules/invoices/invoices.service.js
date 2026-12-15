import { INVOICE_STATUS_METADATA } from '../../shared/invoiceStatuses.js';
import { AppError } from '../../shared/errors.js';
import { invoicesRepository } from './invoices.repository.js';
import { validateInvoice } from './invoice.validation.js';
import { computeInvoice } from './invoice.calculations.js';
import { logActivity } from '../activity-logs/activityLog.js';
import { generateInvoicePdf } from '../../shared/pdf/pdf.service.js';
import { sendEmail, pdfAttachment } from '../../shared/email/email.service.js';
import { buildInvoiceEmail } from '../../shared/email/email.templates.js';
import { resendInvoiceSchema } from './invoices.schema.js';

export const invoicesService = {
  async getSentInvoicePdf(companyId, id) {
    const invoice = await invoicesRepository.findByIdWithDetails(companyId, id);
    if (!invoice) {
      throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
    }
    if (invoice.status === 'draft') {
      throw new AppError(400, 'Cette facture n’a pas encore été envoyée.', 'INVOICE_NOT_SENT');
    }
    return generateInvoicePdf(id, companyId);
  },

  async resendInvoice(companyId, id, body, user) {
    const parsed = resendInvoiceSchema.parse(body || {});
    const invoice = await invoicesRepository.findByIdWithDetails(companyId, id);
    if (!invoice) {
      throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
    }
    if (['draft', 'void'].includes(invoice.status)) {
      throw new AppError(
        400,
        invoice.status === 'void'
          ? 'Une facture annulée ne peut pas être renvoyée.'
          : 'Cette facture n’a pas encore été envoyée.',
        'INVOICE_NOT_SENT'
      );
    }

    const recipient = parsed.to || invoice.contact?.email?.trim();
    if (!recipient) {
      throw new AppError(
        400,
        'Le client ne possède pas d’adresse e-mail.',
        'CUSTOMER_EMAIL_MISSING'
      );
    }

    const { buffer, filename } = await generateInvoicePdf(id, companyId);
    const companyName = invoice.company?.name || process.env.COMPANY_NAME || 'Ma Société';
    const { subject, html, text } = buildInvoiceEmail({
      customerName: invoice.contact?.name || invoice.contactName,
      invoiceNumber: invoice.number,
      issueDate: invoice.issueDate,
      dueDate: invoice.dueDate,
      total: invoice.total,
      companyName,
      message: parsed.message || '',
    });

    try {
      await sendEmail({
        to: recipient,
        subject,
        html,
        text,
        attachments: [pdfAttachment(filename, buffer)],
      });
    } catch (error) {
      if (error?.code === 'EMAIL_NOT_CONFIGURED') {
        throw new AppError(
          502,
          "L'envoi de l'e-mail a échoué. Vérifiez la configuration SMTP.",
          'EMAIL_SEND_FAILED'
        );
      }
      throw error;
    }
    await logActivity({
      entityType: 'invoice',
      entityId: id,
      action: 'resent',
      actor: user,
      companyId,
      metadata: { number: invoice.number, to: recipient },
    });

    return { invoiceId: id, invoiceNumber: invoice.number, to: recipient };
  },

  async createInvoice(body, user) {
    const { errors, isValid } = validateInvoice(body);
    if (!isValid) {
      throw new AppError(400, 'Certains champs sont invalides.', 'VALIDATION_ERROR', errors);
    }

    // Totals are always recalculated here; totals sent by the browser are ignored.
    const { subtotal, tax, total } = computeInvoice(body.items);

    // The company always comes from the logged-in user, never from the body.
    const created = await invoicesRepository.createDraft(
      user.company_id,
      { ...body, notes: (body.notes || '').trim(), subtotal, tax, total },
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
      metadata: { number: created.number, total },
    });

    return invoicesRepository.findByIdWithDetails(user.company_id, created.id);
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

  async sendInvoice(companyId, id, user) {
    const companyName = process.env.COMPANY_NAME || 'Ma Société';

    const result = await invoicesRepository.sendInvoice(
      companyId,
      id,
      user.id,
      async (inv) => {
        const { buffer, filename } = await generateInvoicePdf(id, companyId);
        const { subject, html, text } = buildInvoiceEmail({
          customerName: inv.customerName,
          invoiceNumber: inv.number,
          issueDate: inv.issueDate,
          dueDate: inv.dueDate,
          total: inv.total,
          companyName,
        });
        await sendEmail({
          to: inv.customerEmail,
          subject,
          html,
          text,
          attachments: [pdfAttachment(filename, buffer)],
        });
      }
    );

    if (result.kind === 'not_found') {
      throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
    }
    if (result.kind === 'not_sales') {
      throw new AppError(
        400,
        "Seules les factures de vente peuvent être envoyées par e-mail.",
        'INVOICE_NOT_SALES'
      );
    }
    if (result.kind === 'invalid_email') {
      throw new AppError(
        400,
        "Le client n'a pas d'adresse e-mail valide.",
        'CONTACT_EMAIL_INVALID'
      );
    }
    if (result.kind === 'status') {
      throw new AppError(
        400,
        'Seule une facture brouillon peut être envoyée.',
        'INVALID_STATUS_TRANSITION'
      );
    }
    if (result.kind === 'void') {
      throw new AppError(400, 'Impossible d’envoyer une facture annulée.', 'INVOICE_VOID');
    }
    if (result.kind === 'pending') {
      throw new AppError(
        409,
        'Cette facture fait l’objet d’une demande d’annulation en attente.',
        'VOID_REQUEST_PENDING'
      );
    }

    await logActivity({
      entityType: 'invoice',
      entityId: id,
      action: 'sent',
      actor: user,
      metadata: {
        number: result.invoice.number,
        status: result.invoice.status,
        to: result.to,
        total: result.total,
      },
    });

    return invoicesRepository.findByIdWithDetails(companyId, id);
  },

  async requestVoid(companyId, id, user, reason) {
    await invoicesRepository.requestVoid(companyId, id, user.id, reason);
    await logActivity({
      entityType: 'invoice',
      entityId: id,
      action: 'void_requested',
      actor: user,
      metadata: { reason },
    });
    return invoicesRepository.findByIdWithDetails(companyId, id);
  },

  async approveVoid(companyId, id, user, reason) {
    await invoicesRepository.approveVoid(companyId, id, user.id, reason);
    await logActivity({
      entityType: 'invoice',
      entityId: id,
      action: 'voided',
      actor: user,
      metadata: { reason: reason || null },
    });
    return invoicesRepository.findByIdWithDetails(companyId, id);
  },

  async rejectVoid(companyId, id, user, rejectionReason) {
    await invoicesRepository.rejectVoid(companyId, id, user.id, rejectionReason);
    await logActivity({
      entityType: 'invoice',
      entityId: id,
      action: 'void_rejected',
      actor: user,
      metadata: { rejectionReason: rejectionReason?.trim() || null },
    });
    return invoicesRepository.findByIdWithDetails(companyId, id);
  },

  getStatusesMetadata() {
    return Object.values(INVOICE_STATUS_METADATA);
  },

  buildCsvExport(invoices) {
    const headers = [
      'N° facture',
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
      inv.contactName,
      inv.contactEmail,
      inv.category === 'vente' ? 'Vente' : 'Achat',
      inv.createdAt,
      inv.dueDate,
      inv.total.toFixed(2).replace('.', ','),
      inv.paidAmount.toFixed(2).replace('.', ','),
      inv.balance.toFixed(2).replace('.', ','),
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