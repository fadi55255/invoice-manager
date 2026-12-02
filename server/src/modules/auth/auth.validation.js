import { z } from 'zod';

export const registerSchema = z
  .object({
    username: z.string().trim().min(1, "Le nom d'utilisateur est obligatoire."),
    email: z.string().trim().email('Adresse e-mail invalide.'),
    password: z
      .string()
      .min(8, 'Le mot de passe doit contenir au moins 8 caractères.'),
    mode: z.enum(['create_business', 'join_business'], {
      error: 'Sélectionnez une option d’inscription.',
    }),
    business_name: z.string().trim().optional(),
    business_identifier: z.string().trim().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.mode === 'create_business' && !value.business_name) {
      ctx.addIssue({
        code: 'custom',
        path: ['business_name'],
        message: 'Le nom de l’entreprise est obligatoire.',
      });
    }
    if (value.mode === 'join_business' && !value.business_identifier) {
      ctx.addIssue({
        code: 'custom',
        path: ['business_identifier'],
        message: 'L’identifiant de l’entreprise est obligatoire.',
      });
    }
  });

export const loginSchema = z.object({
  email: z.string().trim().email('Adresse e-mail invalide.'),
  password: z.string().min(1, 'Le mot de passe est obligatoire.'),
});
