import { AppError } from '../../shared/errors.js';
import { logActivity } from '../activity-logs/activityLog.js';
import { roundMoney, toCents, PAYMENT_METHODS } from './payment.calculations.js';
import { PAYMENT_METHOD_LABELS, recordPaymentSchema } from './payments.schema.js';
import { buildCsv, formatCsvAmount } from '../../shared/csv.js';
import { paymentsRepository } from './payments.repository.js';

/** "2026-12-23" -> "23/12/2026" */
function frenchDate(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate || ''));
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

export function buildPaymentsCsv(payments) {
  const headers = [
    'Date du paiement',
    'N° facture',
    'Type',
    'Contact',
    'Montant (DA)',
    'Mode de paiement',
    'Référence',
    'Notes',
    'Enregistré par',
  ];
  const rows = payments.map((p) => [
    frenchDate(p.paymentDate),
    p.invoiceNumber,
    p.direction === 'achat' ? 'Paiement fournisseur' : 'Paiement client',
    p.contactName,
    formatCsvAmount(p.amount),
    PAYMENT_METHOD_LABELS[p.method] || p.method,
    p.reference,
    p.notes,
    p.recordedBy || '',
  ]);
  return buildCsv(headers, rows);
}

export const paymentsService = {
  /** Payment history of the company (filters: dates, method, type, search). */
  async listPayments(companyId, filters) {
    return paymentsRepository.listPayments({ ...filters, companyId });
  },

  /** CSV of every payment matching the filters. */
  async exportPaymentsCsv(companyId, filters) {
    const { data, truncated } = await paymentsRepository.listPaymentsForExport({ ...filters, companyId });
    return { csv: buildPaymentsCsv(data), count: data.length, truncated };
  },

  async recordPayment(body, user) {
    const parsed = recordPaymentSchema.parse(body);
    const amount = roundMoney(parsed.amount);
    if (toCents(amount) <= 0n) {
      throw new AppError(400, 'Le montant doit être supérieur à 0.', 'INVALID_AMOUNT');
    }
    if (!PAYMENT_METHODS.includes(parsed.method)) {
      throw new AppError(400, 'Mode de paiement invalide.', 'INVALID_PAYMENT_METHOD');
    }

    const result = await paymentsRepository.recordPayment(
      user.company_id,
      user.id || null,
      { ...parsed, amount, reference: parsed.reference || '', notes: parsed.notes || '' }
    );
    if (result.kind === 'not_found') {
      throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
    }
    if (result.kind === 'pending') {
      throw new AppError(
        409,
        'Cette facture fait l’objet d’une demande d’annulation en attente.',
        'VOID_REQUEST_PENDING'
      );
    }
    if (result.kind === 'status') {
      throw new AppError(
        400,
        result.status === 'void'
          ? 'Impossible de payer une facture annulée.'
          : 'Cette facture ne peut pas recevoir de paiement.',
        'INVOICE_NOT_PAYABLE'
      );
    }
    if (result.kind === 'over_balance') {
      throw new AppError(
        400,
        `Le paiement dépasse le solde restant de ${result.remaining.toFixed(2)} DA.`,
        'PAYMENT_EXCEEDS_BALANCE',
        { remaining: result.remaining }
      );
    }

    await logActivity({
      entityType: 'payment',
      entityId: result.payment.id,
      action: 'recorded',
      actor: user,
      companyId: user.company_id,
      metadata: {
        invoiceId: result.payment.invoiceId,
        amount: result.payment.amount,
        method: result.payment.method,
      },
    });

    return { payment: result.payment, paid: result.paid, balance: result.balance };
  },

  getOverview(companyId) {
    return paymentsRepository.getOverview(companyId);
  },

  listPayableInvoices(companyId) {
    return paymentsRepository.listPayableInvoices(companyId);
  },
};
