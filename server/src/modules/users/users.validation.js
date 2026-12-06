import { z } from 'zod';
import { ROLES } from '../../shared/permissions.js';

export const userIdParamSchema = z.object({
  id: z.string().uuid('Identifiant d’utilisateur invalide.'),
});

const roleField = z.enum(ROLES, { error: 'Rôle invalide.' });

export const usernameField = z
  .string({ error: "Le nom d'utilisateur est obligatoire." })
  .trim()
  .min(2, "Le nom d'utilisateur doit contenir au moins 2 caractères.")
  .max(100, "Le nom d'utilisateur ne doit pas dépasser 100 caractères.");

export const emailField = z
  .string({ error: "L'adresse e-mail est obligatoire." })
  .trim()
  .toLowerCase()
  .min(1, "L'adresse e-mail est obligatoire.")
  .max(255, "L'adresse e-mail ne doit pas dépasser 255 caractères.")
  .email("Le format de l'e-mail est invalide.");

// bcrypt only uses the first 72 bytes of a password.
export const passwordField = z
  .string({ error: 'Le mot de passe est obligatoire.' })
  .min(8, 'Le mot de passe doit contenir au moins 8 caractères.')
  .max(72, 'Le mot de passe ne doit pas dépasser 72 caractères.');

/**
 * POST /api/users — an admin creates an account inside their own company.
 * `password` is optional: when missing, a temporary password is generated.
 * Unknown fields (company_id, membership_status...) are dropped by zod.
 */
export const createUserSchema = z.object({
  username: usernameField,
  email: emailField,
  role: roleField,
  password: passwordField.optional(),
});

export const changeRoleSchema = z.object({
  role: roleField,
});
