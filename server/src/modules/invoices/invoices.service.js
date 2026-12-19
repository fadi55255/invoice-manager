import { INVOICE_STATUS_METADATA } from '../../shared/invoiceStatuses.js';
import { AppError } from '../../shared/errors.js';
import { invoicesRepository } from './invoices.repository.js';
import { validateInvoice } from './invoice.validation.js';
import { computeInvoice } from './invoice.calculations.js';
import { logActivity } from '../activity-logs/activityLog.js';

export const invoicesService = {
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

    await logActivity({
      entityType: 'invoice',
      entityId: invoice.id,
      action: 'reminder_sent',
      actor: user,
      metadata: { number: invoice.number },
    });

    return { invoiceId: invoice.id, number: invoice.number, reminded: true };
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
