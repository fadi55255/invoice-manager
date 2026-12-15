import { z } from 'zod';

export const attachmentIdParamSchema = z.object({
  id: z.string().uuid('Identifiant de pièce jointe invalide.'),
});

export const invoiceAttachmentsParamSchema = z.object({
  id: z.string().uuid('Identifiant de facture invalide.'),
});
