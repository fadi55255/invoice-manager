import bcrypt from 'bcryptjs';
import { AppError } from '../../shared/errors.js';
import { logActivity } from '../activity-logs/activityLog.js';
import { usersRepository } from '../users/users.repository.js';

const BCRYPT_ROUNDS = 12;

function notFound() {
  return new AppError(404, 'Utilisateur introuvable.', 'USER_NOT_FOUND');
}

function companySummary(companyId) {
  return companyId ? usersRepository.findCompanySummary(companyId) : null;
}

/**
 * Own profile. Every method takes `user` = req.user and only ever reads or
 * writes user.id: there is no way to pass another user's id.
 */
export const profileService = {
  async getProfile(user) {
    const profile = await usersRepository.findById(user.id);
    if (!profile) throw notFound();
    return { ...profile, company: await companySummary(profile.company_id) };
  },

  async updateProfile(user, input) {
    if (input.email) {
      const otherUserId = await usersRepository.findIdByEmail(input.email, user.id);
      if (otherUserId) {
        throw new AppError(409, 'Cette adresse e-mail est déjà utilisée.', 'EMAIL_ALREADY_USED', {
          email: 'Cette adresse e-mail est déjà utilisée par un autre compte.',
        });
      }
    }

    const updated = await usersRepository.updateProfile(user.id, input);
    if (!updated) throw notFound();

    await logActivity({
      entityType: 'user',
      entityId: user.id,
      action: 'profile.updated',
      actor: user,
      metadata: { changedFields: Object.keys(input) },
    });
    return { ...updated, company: await companySummary(updated.company_id) };
  },

  async changePassword(user, { currentPassword, newPassword }) {
    const hash = await usersRepository.getPasswordHash(user.id);
    if (!hash) throw notFound();

    const valid = await bcrypt.compare(currentPassword, hash);
    if (!valid) {
      throw new AppError(400, 'Le mot de passe actuel est incorrect.', 'WRONG_PASSWORD', {
        currentPassword: 'Le mot de passe actuel est incorrect.',
      });
    }

    await usersRepository.updatePassword(user.id, await bcrypt.hash(newPassword, BCRYPT_ROUNDS));
    await logActivity({ entityType: 'user', entityId: user.id, action: 'profile.password_changed', actor: user });
  },
};
