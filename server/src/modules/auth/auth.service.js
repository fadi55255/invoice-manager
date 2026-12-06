import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool, query } from '../../config/pool.js';
import { env } from '../../config/env.js';
import { AppError } from '../../shared/errors.js';
import { logActivity } from '../activity-logs/activityLog.js';
import { COMPANY_COLUMNS, mapCompany } from '../businesses/businesses.service.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export async function generateBusinessIdentifier() {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    let suffix = '';
    for (let i = 0; i < 6; i += 1) {
      suffix += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    }
    const identifier = `BIZ-${suffix}`;
    const result = await query(
      'SELECT 1 FROM companies WHERE identifier = $1',
      [identifier]
    );
    if (result.rowCount === 0) return identifier;
  }
  throw new AppError(500, 'Impossible de générer un identifiant d’entreprise.', 'IDENTIFIER_GENERATION_FAILED');
}

function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      company_id: user.company_id,
      membership_status: user.membership_status,
    },
    env.jwtSecret,
    { expiresIn: '7d' }
  );
}

function mapUser(row) {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    role: row.role,
    membership_status: row.membership_status,
    company_id: row.company_id,
  };
}

export const authService = {
  async register(data) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query(
        'SELECT id FROM users WHERE LOWER(email) = LOWER($1)',
        [data.email.trim()]
      );
      if (existing.rowCount > 0) {
        throw new AppError(409, 'Cette adresse e-mail est déjà utilisée.', 'EMAIL_ALREADY_USED');
      }

      const password_hash = await bcrypt.hash(data.password, 12);
      let company;
      let status = 'pending';
      let role = null;

      if (data.mode === 'create_business') {
        const identifier = await generateBusinessIdentifier();
        const companyResult = await client.query(
          `INSERT INTO companies (name, identifier)
           VALUES ($1, $2)
           RETURNING id, name, identifier, created_at`,
          [data.business_name.trim(), identifier]
        );
        company = companyResult.rows[0];
        status = 'active';
        role = 'admin';
      } else {
        const companyResult = await client.query(
          'SELECT id, name, identifier, created_at FROM companies WHERE UPPER(TRIM(identifier)) = $1',
          [data.business_identifier.trim().toUpperCase()]
        );
        if (companyResult.rowCount === 0) {
          throw new AppError(404, 'Identifiant d’entreprise introuvable.', 'BUSINESS_NOT_FOUND');
        }
        company = companyResult.rows[0];
      }

      const userResult = await client.query(
        `INSERT INTO users (company_id, username, email, password_hash, role, membership_status)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, company_id, username, email, role, membership_status`,
        [company.id, data.username.trim(), data.email.trim().toLowerCase(), password_hash, role, status]
      );
      const user = mapUser(userResult.rows[0]);
      if (data.mode === 'create_business') {
        // The creator owns the company (migration 006).
        await client.query('UPDATE companies SET owner_id = $1 WHERE id = $2', [user.id, company.id]);
      }
      await client.query('COMMIT');

      await logActivity({
        entityType: 'user',
        entityId: user.id,
        action: data.mode === 'create_business' ? 'business.created' : 'membership.requested',
        actor: user,
        metadata: { companyId: company.id, status },
      });

      if (status === 'pending') {
        return { status: 'pending', user, company: { id: company.id, name: company.name, identifier: company.identifier } };
      }
      return {
        token: signToken(user),
        user,
        company: { id: company.id, name: company.name, identifier: company.identifier },
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },

  async login({ email, password }) {
    const result = await query(
      `SELECT id, company_id, username, email, password_hash, role, membership_status
       FROM users WHERE LOWER(email) = LOWER($1)`,
      [email.trim()]
    );
    if (result.rowCount === 0) {
      throw new AppError(401, 'E-mail ou mot de passe incorrect.', 'INVALID_CREDENTIALS');
    }
    const row = result.rows[0];
    const valid = await bcrypt.compare(password, row.password_hash);
    if (!valid) {
      throw new AppError(401, 'E-mail ou mot de passe incorrect.', 'INVALID_CREDENTIALS');
    }
    if (row.membership_status === 'rejected') {
      throw new AppError(403, 'Votre demande d’adhésion a été refusée.', 'MEMBERSHIP_REJECTED');
    }
    if (row.membership_status === 'left') {
      throw new AppError(403, 'Votre adhésion à cette entreprise a pris fin.', 'MEMBERSHIP_LEFT');
    }
    if (row.membership_status === 'deactivated') {
      throw new AppError(
        403,
        'Votre compte a été désactivé. Contactez l’administrateur de votre entreprise.',
        'ACCOUNT_DEACTIVATED'
      );
    }
    if (row.membership_status === 'pending') {
      return { status: 'pending', user: mapUser(row) };
    }

    // Shown on the users screen (migration 008).
    await query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [row.id]);

    const companyResult = await query(
      `SELECT ${COMPANY_COLUMNS} FROM companies WHERE id = $1`,
      [row.company_id]
    );
    const user = mapUser(row);
    return {
      token: signToken(user),
      user,
      company: mapCompany(companyResult.rows[0]),
    };
  },

  async getCurrentUser(userId) {
    const result = await query(
      `SELECT id, company_id, username, email, role, membership_status
       FROM users WHERE id = $1`,
      [userId]
    );
    if (result.rowCount === 0) {
      throw new AppError(404, 'Utilisateur introuvable.', 'USER_NOT_FOUND');
    }
    const row = result.rows[0];
    const user = mapUser(row);
    let company = null;
    if (row.company_id) {
      const companyResult = await query(
        `SELECT ${COMPANY_COLUMNS} FROM companies WHERE id = $1`,
        [row.company_id]
      );
      company = mapCompany(companyResult.rows[0]);
    }
    return { user, company };
  },
};
