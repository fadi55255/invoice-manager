/**
 * profileValidation.js — client-side checks for the profile page.
 * Mirrors server/src/modules/profile/profile.validation.js so users see errors
 * before the request is sent (the server still validates everything).
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[0-9+().\s-]*$/;

/* Same rules as server/src/modules/profile/profile.validation.js */
export function validateProfile(values) {
  const errors = {};
  const username = values.username.trim();
  if (username.length < 2) errors.username = "Le nom d'utilisateur doit contenir au moins 2 caractères.";
  else if (username.length > 100) errors.username = '100 caractères maximum.';

  const email = values.email.trim();
  if (!email) errors.email = "L'adresse e-mail est obligatoire.";
  else if (!EMAIL_RE.test(email) || email.length > 255) errors.email = "Le format de l'e-mail est invalide.";

  const phone = values.phone.trim();
  if (phone.length > 50) errors.phone = '50 caractères maximum.';
  else if (!PHONE_RE.test(phone)) errors.phone = 'Utilisez uniquement des chiffres, espaces et + ( ) - .';
  return errors;
}

export function validatePassword(values) {
  const errors = {};
  if (!values.currentPassword) errors.currentPassword = 'Saisissez votre mot de passe actuel.';
  if (values.newPassword.length < 8) errors.newPassword = 'Le nouveau mot de passe doit contenir au moins 8 caractères.';
  else if (values.newPassword.length > 72) errors.newPassword = '72 caractères maximum.';
  else if (values.newPassword === values.currentPassword)
    errors.newPassword = 'Le nouveau mot de passe doit être différent de l’actuel.';
  if (!values.confirmPassword) errors.confirmPassword = 'Confirmez le nouveau mot de passe.';
  else if (values.confirmPassword !== values.newPassword)
    errors.confirmPassword = 'Les mots de passe ne correspondent pas.';
  return errors;
}
