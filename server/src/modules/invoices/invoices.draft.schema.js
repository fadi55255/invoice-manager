import { z } from 'zod';

export const draftIdParamSchema = z.object({ id: z.string().uuid('Identifiant de facture invalide.') });

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide (format AAAA-MM-JJ).');

const itemSchema = z.object({
  description: z.string().trim().min(1, 'La description est obligatoire.').max(500),
  quantity: z.coerce.number().positive('La quantité doit être supérieure à 0.'),
  unitPrice: z.coerce.number().min(0, 'Le prix unitaire ne peut pas être négatif.'),
  taxRate: z.coerce.number().min(0).max(100).default(19),
});

// Body of PUT /api/invoices/:id/draft
export const updateDraftSchema = z.object({
  contactId: z.string().uuid().optional(),
  issueDate: ymd.optional(),
  dueDate: ymd.optional(),
  notes: z.string().max(2000).optional(),
  items: z.array(itemSchema).min(1, 'Ajoutez au moins une ligne à la facture.'),
});