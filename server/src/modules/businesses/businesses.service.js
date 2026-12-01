import { query } from '../../config/pool.js';
import { AppError } from '../../shared/errors.js';
import { logActivity } from '../activity-logs/activityLog.js';

export const COMPANY_COLUMNS = `id, name, identifier, owner_id, address, city, postal_code,
  country, phone, email, tax_id, logo_url, created_at, updated_at`;

// API field -> database column, for the fields an admin may edit.
const EDITABLE_COLUMNS = {
  name: 'name',
  address: 'address',
  city: 'city',
  postalCode: 'postal_code',
  country: 'country',
  phone: 'phone',
  email: 'email',
  taxId: 'tax_id',
  logoUrl: 'logo_url',
};

export function mapCompany(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    identifier: row.identifier,
    ownerId: row.owner_id ?? null,
    address: row.address ?? '',
    city: row.city ?? '',
    postalCode: row.postal_code ?? '',
    country: row.country ?? '',
    phone: row.phone ?? '',
    email: row.email ?? '',
    taxId: row.tax_id ?? '',
    logoUrl: row.logo_url ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function countActiveAdmins(companyId) {
  const result = await query(
    `SELECT COUNT(*)::text AS total FROM users
     WHERE company_id = $1 AND membership_status = 'active' AND role = 'admin'`,
    [companyId]
  );
  return Number(result.rows[0].total);
}

export const businessesService = {
  async getBusiness(companyId) {
    const result = await query(
      `SELECT ${COMPANY_COLUMNS} FROM companies WHERE id = $1`,
      [companyId]
    );
    if (result.rowCount === 0) {
      throw new AppError(404, 'Entreprise introuvable.', 'BUSINESS_NOT_FOUND');
    }
    return mapCompany(result.rows[0]);
  },

  /** Company details (admin only). Only the actor's own company can be updated. */
  async updateBusiness(actor, input) {
    const setClauses = [];
    const params = [];
    for (const [key, column] of Object.entries(EDITABLE_COLUMNS)) {
      if (input[key] !== undefined) {
        params.push(input[key]);
        setClauses.push(`${column} = $${params.length}`);
      }
    }
    params.push(actor.id);
    setClauses.push(`updated_by = $${params.length}`);
    params.push(actor.company_id);

    const result = await query(
      `UPDATE companies
       SET ${setClauses.join(', ')}
       WHERE id = $${params.length}
       RETURNING ${COMPANY_COLUMNS}`,
      params
    );
    if (result.rowCount === 0) {
      throw new AppError(404, 'Entreprise introuvable.', 'BUSINESS_NOT_FOUND');
    }

    await logActivity({
      entityType: 'company',
      entityId: actor.company_id,
      action: 'company.updated',
      actor,
      metadata: { changedFields: Object.keys(input) },
    });
    return mapCompany(result.rows[0]);
  },

  async listMembers(companyId) {
    const result = await query(
      `SELECT id, username, email, role, membership_status, created_at
       FROM users
       WHERE company_id = $1
         AND membership_status IN ('active', 'pending')
       ORDER BY membership_status ASC, created_at DESC`,
      [companyId]
    );
    return result.rows;
  },

  async approveRequest(actor, userId, role) {
    const result = await query(
      `UPDATE users
       SET role = $1, membership_status = 'active', updated_at = NOW()
       WHERE id = $2 AND company_id = $3 AND membership_status = 'pending'
       RETURNING id, username, email, role, membership_status`,
      [role, userId, actor.company_id]
    );
    if (result.rowCount === 0) {
      throw new AppError(404, 'Demande d’adhésion introuvable.', 'MEMBERSHIP_REQUEST_NOT_FOUND');
    }
    await logActivity({ entityType: 'user', entityId: userId, action: 'membership.approved', actor, metadata: { role } });
    return result.rows[0];
  },

  async rejectRequest(actor, userId) {
    const result = await query(
      `UPDATE users
       SET company_id = NULL, role = NULL, membership_status = 'rejected', updated_at = NOW()
       WHERE id = $1 AND company_id = $2 AND membership_status = 'pending'
       RETURNING id, username, email, role, membership_status`,
      [userId, actor.company_id]
    );
    if (result.rowCount === 0) {
      throw new AppError(404, 'Demande d’adhésion introuvable.', 'MEMBERSHIP_REQUEST_NOT_FOUND');
    }
    await logActivity({ entityType: 'user', entityId: userId, action: 'membership.rejected', actor });
    return result.rows[0];
  },

  async changeRole(actor, userId, role) {
    const target = await query(
      `SELECT id, role, membership_status FROM users
       WHERE id = $1 AND company_id = $2 AND membership_status = 'active'`,
      [userId, actor.company_id]
    );
    if (target.rowCount === 0) {
      throw new AppError(404, 'Membre introuvable.', 'MEMBER_NOT_FOUND');
    }
    if (target.rows[0].role === 'admin' && role !== 'admin') {
      const count = await countActiveAdmins(actor.company_id);
      if (count <= 1) {
        throw new AppError(400, 'Impossible de rétrograder le dernier administrateur de l’entreprise.', 'LAST_ADMIN');
      }
    }
    const result = await query(
      `UPDATE users SET role = $1, updated_at = NOW()
       WHERE id = $2 AND company_id = $3
       RETURNING id, username, email, role, membership_status`,
      [role, userId, actor.company_id]
    );
    await logActivity({ entityType: 'user', entityId: userId, action: 'member.role_changed', actor, metadata: { role } });
    return result.rows[0];
  },

  async removeMember(actor, userId) {
    const target = await query(
      `SELECT id, role, membership_status FROM users
       WHERE id = $1 AND company_id = $2 AND membership_status = 'active'`,
      [userId, actor.company_id]
    );
    if (target.rowCount === 0) {
      throw new AppError(404, 'Membre introuvable.', 'MEMBER_NOT_FOUND');
    }
    if (target.rows[0].role === 'admin') {
      const count = await countActiveAdmins(actor.company_id);
      if (count <= 1) {
        throw new AppError(400, 'Impossible de supprimer le dernier administrateur de l’entreprise.', 'LAST_ADMIN');
      }
    }
    const result = await query(
      `UPDATE users
       SET company_id = NULL, role = NULL, membership_status = 'left', updated_at = NOW()
       WHERE id = $1 AND company_id = $2
       RETURNING id, username, email, role, membership_status`,
      [userId, actor.company_id]
    );
    await logActivity({ entityType: 'user', entityId: userId, action: 'member.removed', actor });
    return result.rows[0];
  },

  async leaveBusiness(user) {
    if (user.role === 'admin') {
      const count = await countActiveAdmins(user.company_id);
      if (count <= 1) {
        throw new AppError(400, 'Impossible de quitter l’entreprise : vous êtes le dernier administrateur actif.', 'LAST_ADMIN');
      }
    }
    const result = await query(
      `UPDATE users
       SET company_id = NULL, role = NULL, membership_status = 'left', updated_at = NOW()
       WHERE id = $1 AND company_id = $2 AND membership_status = 'active'
       RETURNING id, username, email, role, membership_status`,
      [user.id, user.company_id]
    );
    if (result.rowCount === 0) {
      throw new AppError(404, 'Adhésion active introuvable.', 'MEMBERSHIP_NOT_FOUND');
    }
    await logActivity({ entityType: 'user', entityId: user.id, action: 'member.left', actor: user });
    return result.rows[0];
  },
};
