import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../shared/errors.js';
import { query } from '../config/pool.js';
import { PERMISSIONS, ROLES as VALID_ROLES } from '../shared/permissions.js';

// Company used by the local auth bypass (DEV_BYPASS_AUTH=true). Set DEV_COMPANY_ID
// in server/.env to the id of a company in your database to browse its data.
const DEV_COMPANY_ID =
  process.env.DEV_COMPANY_ID || '00000000-0000-4000-8000-0000000000c0';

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
        // A deactivated account is logged out immediately, even with a valid token.
        if (dbUser.membership_status === 'deactivated') {
          return next(
            new AppError(401, 'Votre compte a été désactivé.', 'ACCOUNT_DEACTIVATED')
          );
        }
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
      company_id: DEV_COMPANY_ID,
      membership_status: 'active',
    };
    return next();
  }

  return next(new AppError(401, 'Authentification requise.', 'UNAUTHORIZED'));
}

/**
 * Role check for one action of the permission table (server/src/shared/permissions.js).
 * Usage: router.post('/', requirePermission('contacts.create'), handler)
 */
export function requirePermission(action) {
  const allowedRoles = PERMISSIONS[action];
  if (!allowedRoles) {
    // Fail at startup rather than silently allowing an unknown action.
    throw new Error(`Unknown permission "${action}" (see shared/permissions.js).`);
  }
  return requireRole(...allowedRoles);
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

/**
 * The user must be an ACTIVE member of a company. After this middleware,
 * req.user.company_id is guaranteed and every query must be filtered by it.
 */
export function requireCompany(req, _res, next) {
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
  if (!req.user.company_id) {
    return next(
      new AppError(
        403,
        'Vous n’êtes rattaché à aucune entreprise.',
        'NO_COMPANY'
      )
    );
  }
  return next();
}

// Kept for existing imports.
export const requireActiveMember = requireCompany;
