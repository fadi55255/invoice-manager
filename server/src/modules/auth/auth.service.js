import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool, query } from '../../config/pool.js';
import { env } from '../../config/env.js';
import { AppError } from '../../shared/errors.js';
import { logActivity } from '../activity-logs/activityLog.js';

const IDENTIFIER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

async function generateBusinessIdentifier() {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    let suffix = '';
    for (let index = 0; index < 6; index += 1) {
      suffix += IDENTIFIER_ALPHABET[
        Math.floor(Math.random() * IDENTIFIER_ALPHABET.length)
      ];
    }
    const identifier = `BIZ-${suffix}`;
    const existing = await query(
      'SELECT 1 FROM companies WHERE identifier = $1',
      [identifier]
    );
    if (existing.rowCount === 0) return identifier;
  }
  throw new AppError(
    500,
    'Impossible de générer un identifiant d’entreprise.',
    'IDENTIFIER_GENERATION_FAILED'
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

function mapCompany(row) {
  if (!row) return null;
  return { id: row.id, name: row.name, identifier: row.identifier };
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
        throw new AppError(
          409,
          'Cette adresse e-mail est déjà utilisée.',
          'EMAIL_ALREADY_USED'
        );
      }

      let company;
      let role = null;
      let membershipStatus = 'pending';

      if (data.mode === 'create_business') {
        const identifier = await generateBusinessIdentifier();
        const companyResult = await client.query(
          `INSERT INTO companies (name, identifier)
           VALUES ($1, $2)
           RETURNING id, name, identifier`,
          [data.business_name.trim(), identifier]
        );
        company = companyResult.rows[0];
        role = 'admin';
        membershipStatus = 'active';
      } else {
        const companyResult = await client.query(
          `SELECT id, name, identifier
           FROM companies
           WHERE UPPER(TRIM(identifier)) = $1`,
          [data.business_identifier.trim().toUpperCase()]
        );
        if (companyResult.rowCount === 0) {
          throw new AppError(
            404,
            'Identifiant d’entreprise introuvable.',
            'BUSINESS_NOT_FOUND'
          );
        }
        company = companyResult.rows[0];
      }

      const passwordHash = await bcrypt.hash(data.password, 12);
      const userResult = await client.query(
        `INSERT INTO users (
           company_id, username, email, password_hash, role, membership_status
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, company_id, username, email, role, membership_status`,
        [
          company.id,
          data.username.trim(),
          data.email.trim().toLowerCase(),
          passwordHash,
          role,
          membershipStatus,
        ]
      );
      const user = mapUser(userResult.rows[0]);

      await client.query('COMMIT');

      await logActivity({
        entityType: 'user',
        entityId: user.id,
        action:
          data.mode === 'create_business'
            ? 'business.created'
            : 'membership.requested',
        actor: user,
        metadata: { companyId: company.id, status: membershipStatus },
      });

      if (membershipStatus === 'pending') {
        return { status: 'pending', user, company: mapCompany(company) };
      }
      return {
        token: signToken(user),
        user,
        company: mapCompany(company),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  async login({ email, password }) {
    const result = await query(
      `SELECT id, company_id, username, email, password_hash, role, membership_status
       FROM users
       WHERE LOWER(email) = LOWER($1)`,
      [email.trim()]
    );
    if (result.rowCount === 0) {
      throw new AppError(
        401,
        'E-mail ou mot de passe incorrect.',
        'INVALID_CREDENTIALS'
      );
    }

    const row = result.rows[0];
    if (!(await bcrypt.compare(password, row.password_hash))) {
      throw new AppError(
        401,
        'E-mail ou mot de passe incorrect.',
        'INVALID_CREDENTIALS'
      );
    }
    if (row.membership_status === 'rejected') {
      throw new AppError(
        403,
        'Votre demande d’adhésion a été refusée.',
        'MEMBERSHIP_REJECTED'
      );
    }
    if (row.membership_status === 'left') {
      throw new AppError(
        403,
        'Votre adhésion à cette entreprise a pris fin.',
        'MEMBERSHIP_LEFT'
      );
    }

    const companyResult = await query(
      'SELECT id, name, identifier FROM companies WHERE id = $1',
      [row.company_id]
    );
    const user = mapUser(row);
    if (row.membership_status === 'pending') {
      return { status: 'pending', user, company: mapCompany(companyResult.rows[0]) };
    }

    return {
      token: signToken(user),
      user,
      company: mapCompany(companyResult.rows[0]),
    };
  },

  async getCurrentUser(userId) {
    const result = await query(
      `SELECT id, company_id, username, email, role, membership_status
       FROM users
       WHERE id = $1`,
      [userId]
    );
    if (result.rowCount === 0) {
      throw new AppError(404, 'Utilisateur introuvable.', 'USER_NOT_FOUND');
    }

    const row = result.rows[0];
    const companyResult = row.company_id
      ? await query(
          'SELECT id, name, identifier FROM companies WHERE id = $1',
          [row.company_id]
        )
      : null;

    return {
      user: mapUser(row),
      company: mapCompany(companyResult?.rows[0]),
    };
  },
};
