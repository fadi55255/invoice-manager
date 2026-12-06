import bcrypt from 'bcryptjs';
import { randomInt } from 'node:crypto';
import { AppError } from '../../shared/errors.js';
import { logActivity } from '../activity-logs/activityLog.js';
import { usersRepository } from './users.repository.js';

const BCRYPT_ROUNDS = 12;
// No 0/O/1/l/I so the password is easy to read out loud.
const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

/** 12 random characters, always with at least one letter and one digit. */
export function generateTemporaryPassword(length = 12) {
  for (;;) {
    let password = '';
    for (let i = 0; i < length; i += 1) {
      password += PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)];
    }
    if (/[A-Za-z]/.test(password) && /\d/.test(password)) return password;
  }
}

function notFound() {
  return new AppError(404, 'Utilisateur introuvable.', 'USER_NOT_FOUND');
}

/**
 * Users screen. `actor` is req.user: the company always comes from the
 * logged-in admin, never from the request.
 */
export const usersService = {
  async listUsers(actor) {
    return usersRepository.listByCompany(actor.company_id);
  },

  async createUser(actor, input) {
    const existing = await usersRepository.findIdByEmail(input.email);
    if (existing) {
      throw new AppError(409, 'Cette adresse e-mail est déjà utilisée.', 'EMAIL_ALREADY_USED', {
        email: 'Cette adresse e-mail est déjà utilisée.',
      });
    }

    const temporaryPassword = input.password ? null : generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(input.password || temporaryPassword, BCRYPT_ROUNDS);

    const user = await usersRepository.create({
      companyId: actor.company_id,
      username: input.username,
      email: input.email,
      passwordHash,
      role: input.role,
      createdBy: actor.id,
    });

    await logActivity({
      entityType: 'user',
      entityId: user.id,
      action: 'user.created',
      actor,
      metadata: { role: user.role, email: user.email },
    });

    // The temporary password is returned ONCE so the admin can share it.
    return { user, temporaryPassword };
  },

  async changeRole(actor, userId, role) {
    const target = await usersRepository.findInCompany(actor.company_id, userId);
    if (!target) throw notFound();
    if (target.membership_status !== 'active') {
      throw new AppError(400, 'Seul le rôle d’un compte actif peut être modifié.', 'USER_NOT_ACTIVE');
    }
    if (target.role === role) return target;

    if (target.role === 'admin' && role !== 'admin') {
      const admins = await usersRepository.countActiveAdmins(actor.company_id);
      if (admins <= 1) {
        throw new AppError(
          400,
          'Impossible de rétrograder le dernier administrateur de l’entreprise.',
          'LAST_ADMIN'
        );
      }
    }

    const updated = await usersRepository.updateRole(actor.company_id, userId, role);
    if (!updated) throw notFound();

    await logActivity({
      entityType: 'user',
      entityId: userId,
      action: 'user.role_changed',
      actor,
      metadata: { from: target.role, to: role },
    });
    return updated;
  },

  async deactivateUser(actor, userId) {
    if (userId === actor.id) {
      throw new AppError(400, 'Vous ne pouvez pas désactiver votre propre compte.', 'CANNOT_DEACTIVATE_SELF');
    }
    const target = await usersRepository.findInCompany(actor.company_id, userId);
    if (!target) throw notFound();
    if (target.membership_status !== 'active') {
      throw new AppError(400, 'Ce compte n’est pas actif.', 'USER_NOT_ACTIVE');
    }
    if (target.role === 'admin') {
      const admins = await usersRepository.countActiveAdmins(actor.company_id);
      if (admins <= 1) {
        throw new AppError(
          400,
          'Impossible de désactiver le dernier administrateur de l’entreprise.',
          'LAST_ADMIN'
        );
      }
    }

    const updated = await usersRepository.setStatus(actor.company_id, userId, 'deactivated');
    if (!updated) throw notFound();

    await logActivity({ entityType: 'user', entityId: userId, action: 'user.deactivated', actor });
    return updated;
  },

  async reactivateUser(actor, userId) {
    const target = await usersRepository.findInCompany(actor.company_id, userId);
    if (!target) throw notFound();
    if (target.membership_status !== 'deactivated') {
      throw new AppError(400, 'Ce compte n’est pas désactivé.', 'USER_NOT_DEACTIVATED');
    }

    const updated = await usersRepository.setStatus(actor.company_id, userId, 'active');
    if (!updated) throw notFound();

    await logActivity({ entityType: 'user', entityId: userId, action: 'user.reactivated', actor });
    return updated;
  },
};
