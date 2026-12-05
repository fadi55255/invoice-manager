import { z } from 'zod';
import { AppError } from '../../shared/errors.js';

const CONTACT_TYPE_ALIASES = {
  all: 'all',
  tous: 'all',
  toutes: 'all',
  client: 'client',
  clients: 'client',
  customer: 'client',
  customers: 'client',
  fournisseur: 'fournisseur',
  fournisseurs: 'fournisseur',
  supplier: 'fournisseur',
  suppliers: 'fournisseur',
};

function parseContactTypeFilter(raw) {
  if (raw === undefined || raw === null) return 'all';
  const token = String(raw).trim().toLowerCase();
  if (!token) return 'all';

  const mapped = CONTACT_TYPE_ALIASES[token];
  if (!mapped) {
    throw new AppError(
      400,
      'Type de contact invalide. Utilisez "all", "client" (customer) ou "fournisseur" (supplier).',
      'VALIDATION_ERROR',
      { type: 'Type de contact invalide.' }
    );
  }
  return mapped;
}

export const uuidParamSchema = z.object({
  id: z.string().uuid('Identifiant de contact invalide.'),
});

export const createContactSchema = z.object({
  type: z
    .string()
    .refine((v) => v === 'client' || v === 'fournisseur', {
      message: 'Le type doit être "client" ou "fournisseur".',
    }),
  name: z
    .string()
    .trim()
    .min(1, 'Le nom est obligatoire.')
    .max(255, 'Le nom ne doit pas dépasser 255 caractères.'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "L'adresse e-mail est obligatoire.")
    .email("Le format de l'e-mail est invalide.")
    .max(255),
  phone: z.string().trim().max(50).optional().default(''),
  nif: z.string().trim().max(100).optional().default(''),
  address: z.string().trim().max(500).optional().default(''),
  city: z.string().trim().max(120).optional().default(''),
  postalCode: z.string().trim().max(20).optional().default(''),
});

export const updateContactPutSchema = createContactSchema;

export const updateContactPatchSchema = createContactSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Au moins un champ doit être fourni pour la mise à jour.',
  });

export const listContactsQuerySchema = z
  .object({
    type: z.string().optional(),
    archived: z.string().optional(),
    city: z.string().optional(),
    q: z.string().optional(),
    search: z.string().optional(),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  })
  .transform((raw) => {
    const type = parseContactTypeFilter(raw.type);

    const archivedRaw = (raw.archived || '').trim().toLowerCase() || 'false';
    if (!['false', 'true', 'all'].includes(archivedRaw)) {
      throw new AppError(
        400,
        'Paramètre archived invalide. Utilisez "false", "true" ou "all".',
        'VALIDATION_ERROR',
        { archived: 'Paramètre archived invalide.' }
      );
    }

    const city = (raw.city || '').trim() || undefined;
    const q = (raw.q ?? raw.search ?? '').trim() || undefined;

    return {
      type,
      archived: archivedRaw,
      city,
      q,
      page: raw.page,
      limit: raw.limit,
    };
  });
