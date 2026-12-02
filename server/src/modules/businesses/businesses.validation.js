import { z } from 'zod';

// ~512 KB image once base64-encoded (base64 adds about 33%).
export const MAX_LOGO_LENGTH = 700_000;
const DATA_URL_LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

const logoSchema = z
  .union([z.string().trim(), z.null()])
  .transform((value) => (value ? value : null))
  .refine((value) => value === null || value.length <= MAX_LOGO_LENGTH, {
    message: 'Le logo ne doit pas dépasser 500 Ko.',
  })
  .refine(
    (value) =>
      value === null ||
      DATA_URL_LOGO.test(value) ||
      /^https:\/\/[^\s"'<>]+$/.test(value),
    { message: 'Le logo doit être une image PNG, JPEG ou WebP.' }
  );

/**
 * PATCH /api/business/me — every field is optional, unknown fields
 * (id, identifier, owner_id, company_id...) are silently dropped by zod.
 */
export const updateCompanySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Le nom de l’entreprise est obligatoire.')
      .max(255, 'Le nom ne doit pas dépasser 255 caractères.'),
    address: z.string().trim().max(500, '500 caractères maximum.'),
    city: z.string().trim().max(120, '120 caractères maximum.'),
    postalCode: z.string().trim().max(20, '20 caractères maximum.'),
    country: z.string().trim().max(120, '120 caractères maximum.'),
    phone: z.string().trim().max(50, '50 caractères maximum.'),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(255)
      .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
        message: "Le format de l'e-mail est invalide.",
      }),
    taxId: z.string().trim().max(100, '100 caractères maximum.'),
    logoUrl: logoSchema,
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Au moins un champ doit être fourni pour la mise à jour.',
  });
