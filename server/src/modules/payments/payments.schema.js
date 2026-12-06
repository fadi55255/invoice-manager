import { z } from 'zod';
import { PAYMENT_METHODS } from './payment.calculations.js';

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
