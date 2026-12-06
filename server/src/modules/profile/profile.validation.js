import { z } from 'zod';
import {
  emailField,
  passwordField,
  usernameField,
} from '../users/users.validation.js';

/**
 * PATCH /api/profile — the only fields a user may change on their own account.
 * Everything else sent in the body (id, role, company_id, membership_status...)
 * is silently dropped by zod, so a user can never promote themselves.
 */
export const updateProfileSchema = z
  .object({
    username: usernameField,
    email: emailField,
    phone: z
      .string()
      .trim()
      .max(50, 'Le téléphone ne doit pas dépasser 50 caractères.')
      .regex(/^[0-9+().\s-]*$/, 'Le téléphone ne peut contenir que des chiffres, espaces, +, -, ( et ).'),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Au moins un champ doit être fourni pour la mise à jour.',
  });

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string({ error: 'Le mot de passe actuel est obligatoire.' })
      .min(1, 'Le mot de passe actuel est obligatoire.'),
    newPassword: passwordField,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    path: ['newPassword'],
    message: 'Le nouveau mot de passe doit être différent de l’actuel.',
  });
