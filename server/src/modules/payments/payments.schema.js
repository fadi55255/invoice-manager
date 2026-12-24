import { z } from 'zod';
import { PAYMENT_METHODS } from './payment.calculations.js';
import { AppError } from '../../shared/errors.js';

const validDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Date de paiement invalide.');

export const recordPaymentSchema = z.object({
  invoice_id: z.string().uuid('Facture invalide.'),
  amount: z.coerce.number().finite('Montant invalide.').positive('Le montant doit être supérieur à 0.'),
  payment_date: validDate,
  method: z.enum(PAYMENT_METHODS, { message: 'Mode de paiement invalide.' }),
  reference: z.string().optional().default(''),
  notes: z.string().optional().default(''),
});

/** Labels shown in the payment history and in the CSV export. */
export const PAYMENT_METHOD_LABELS = {
  cash: 'Espèces',
  bank_transfer: 'Virement bancaire',
  card: 'Carte bancaire',
  cheque: 'Chèque',
  virement: 'Virement bancaire', // older demo data
};

function validationError(field, message) {
  return new AppError(400, message, 'VALIDATION_ERROR', { [field]: message });
}

function optionalIsoDate(value, field) {
  const text = String(value ?? '').trim();
  if (!text) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const date = match ? new Date(`${text}T00:00:00Z`) : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
    throw validationError(field, `${field} doit être une date valide au format YYYY-MM-DD.`);
  }
  return text;
}

/**
 * Filters of the payment history (GET /api/payments and /api/payments/export).
 * dateFrom / dateTo filter the payment date; direction "vente" = money received,
 * "achat" = money paid to suppliers; q searches invoice number, contact and reference.
 */
export const listPaymentsQuerySchema = z
  .object({
    dateFrom: z.string().optional(),
    dateTo: z.string().optional(),
    method: z.string().optional(),
    direction: z.string().optional(),
    q: z.string().optional(),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  })
  .transform((raw) => {
    const dateFrom = optionalIsoDate(raw.dateFrom, 'dateFrom');
    const dateTo = optionalIsoDate(raw.dateTo, 'dateTo');
    if (dateFrom && dateTo && dateFrom > dateTo) {
      throw validationError('dateRange', 'La date de début doit être antérieure ou égale à la date de fin.');
    }

    const method = String(raw.method ?? '').trim();
    if (method && method !== 'all' && !PAYMENT_METHODS.includes(method)) {
      throw validationError('method', 'Mode de paiement invalide.');
    }

    const direction = String(raw.direction ?? '').trim().toLowerCase();
    if (direction && direction !== 'all' && direction !== 'vente' && direction !== 'achat') {
      throw validationError('direction', 'Le type doit être "vente" ou "achat".');
    }

    const q = String(raw.q ?? '').trim().slice(0, 100);
    return {
      dateFrom,
      dateTo,
      method: method && method !== 'all' ? method : undefined,
      direction: direction && direction !== 'all' ? direction : undefined,
      q: q || undefined,
      page: raw.page,
      limit: raw.limit,
    };
  });
