import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../shared/errors.js';
import { query } from '../config/pool.js';

const VALID_ROLES = ['admin', 'accountant', 'viewer'];

export async function authenticate(req, _res, next) {
  const authHeader = req.headers.authorization;

  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    try {
      const decoded = jwt.verify(token, env.jwtSecret);
      const roleCandidate = String(
        decoded.role || decoded.user_metadata?.role || 'viewer'
      ).toLowerCase();

      const role = VALID_ROLES.includes(roleCandidate)
        ? roleCandidate
        : 'viewer';

      const userId = decoded.sub || decoded.id;
      if (userId) {
        const result = await query(
          `SELECT id, email, role, company_id, membership_status
           FROM users WHERE id = $1`,
          [userId]
        );
        if (result.rowCount === 0) {
          return next(new AppError(401, 'Compte introuvable.', 'USER_NOT_FOUND'));
        }
        const dbUser = result.rows[0];
        req.user = {
          id: dbUser.id,
          email: dbUser.email,
          role: dbUser.role,
          company_id: dbUser.company_id,
          membership_status: dbUser.membership_status,
        };
        return next();
      }

      req.user = {
        id: decoded.sub || decoded.id || '00000000-0000-0000-0000-000000000000',
        email: decoded.email || 'unknown@local',
        role,
        company_id: decoded.company_id || null,
        membership_status: decoded.membership_status || 'active',
      };
      return next();
    } catch {
      return next(
        new AppError(401, 'Token JWT invalide ou expiré.', 'INVALID_TOKEN')
      );
    }
  }

  if (env.devBypassAuth) {
    const headerRole = String(
      req.headers['x-dev-role'] || 'admin'
    ).toLowerCase();
    const role = VALID_ROLES.includes(headerRole) ? headerRole : 'admin';

    req.user = {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'sara@masociete.dz',
      role,
      company_id: null,
      membership_status: 'active',
    };
    return next();
  }

  return next(new AppError(401, 'Authentification requise.', 'UNAUTHORIZED'));
}

export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(
        new AppError(401, 'Authentification requise.', 'UNAUTHORIZED')
      );
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          403,
          "Vous n'avez pas les droits nécessaires pour effectuer cette action.",
          'FORBIDDEN',
          { requiredRoles: allowedRoles, currentRole: req.user.role }
        )
      );
    }
    return next();
  };
}

export function requireActiveMember(req, _res, next) {
  if (!req.user) {
    return next(
      new AppError(401, 'Authentification requise.', 'UNAUTHORIZED')
    );
  }
  if (req.user.membership_status !== 'active') {
    return next(
      new AppError(
        403,
        'Votre adhésion doit être approuvée avant d’accéder à cette entreprise.',
        'MEMBERSHIP_NOT_ACTIVE'
      )
    );
  }
  return next();
}
