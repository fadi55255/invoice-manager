import { query } from '../../config/pool.js';

// Never select password_hash here: these rows are sent to the browser.
const USER_COLUMNS = `id, company_id, username, email, phone, role, membership_status,
  created_at, updated_at, last_login_at, deactivated_at`;

function toIso(value) {
  return value ? new Date(value).toISOString() : null;
}

export function mapUserRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    company_id: row.company_id,
    username: row.username,
    email: row.email,
    phone: row.phone ?? '',
    role: row.role,
    membership_status: row.membership_status,
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
    last_login_at: toIso(row.last_login_at),
    deactivated_at: toIso(row.deactivated_at),
  };
}

/**
 * Data access for the users table.
 * Company isolation: every "team" query takes the admin's companyId; a user of
 * another company behaves exactly like a user that does not exist.
 */
export const usersRepository = {
  // ---------------------------------------------------------------------------
  // Users screen (admin, scoped to one company)
  // ---------------------------------------------------------------------------
  async listByCompany(companyId) {
    const result = await query(
      `SELECT ${USER_COLUMNS} FROM users
       WHERE company_id = $1
         AND membership_status IN ('active', 'pending', 'deactivated')
       ORDER BY
         CASE membership_status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END,
         created_at ASC`,
      [companyId]
    );
    return result.rows.map(mapUserRow);
  },

  async findInCompany(companyId, id) {
    const result = await query(
      `SELECT ${USER_COLUMNS} FROM users WHERE company_id = $1 AND id = $2`,
      [companyId, id]
    );
    return mapUserRow(result.rows[0]);
  },

  async countActiveAdmins(companyId) {
    const result = await query(
      `SELECT COUNT(*)::int AS total FROM users
       WHERE company_id = $1 AND membership_status = 'active' AND role = 'admin'`,
      [companyId]
    );
    return result.rows[0].total;
  },

  async create({ companyId, username, email, passwordHash, role, createdBy }) {
    const result = await query(
      `INSERT INTO users (company_id, username, email, password_hash, role, membership_status, created_by)
       VALUES ($1, $2, $3, $4, $5, 'active', $6)
       RETURNING ${USER_COLUMNS}`,
      [companyId, username, email, passwordHash, role, createdBy]
    );
    return mapUserRow(result.rows[0]);
  },

  async updateRole(companyId, id, role) {
    const result = await query(
      `UPDATE users SET role = $3
       WHERE company_id = $1 AND id = $2 AND membership_status = 'active'
       RETURNING ${USER_COLUMNS}`,
      [companyId, id, role]
    );
    return mapUserRow(result.rows[0]);
  },

  /** status: 'active' (reactivate) or 'deactivated'. */
  async setStatus(companyId, id, status) {
    const result = await query(
      `UPDATE users
       SET membership_status = $3::varchar,
           deactivated_at = CASE WHEN $3::varchar = 'deactivated' THEN NOW() ELSE NULL END
       WHERE company_id = $1 AND id = $2
       RETURNING ${USER_COLUMNS}`,
      [companyId, id, status]
    );
    return mapUserRow(result.rows[0]);
  },

  // ---------------------------------------------------------------------------
  // Shared helpers
  // ---------------------------------------------------------------------------
  /** Id of a user (any company) using this e-mail, ignoring excludeId. */
  async findIdByEmail(email, excludeId = null) {
    const result = await query(
      `SELECT id FROM users
       WHERE LOWER(email) = LOWER($1) AND ($2::uuid IS NULL OR id <> $2::uuid)`,
      [email, excludeId]
    );
    return result.rows[0]?.id ?? null;
  },

  // ---------------------------------------------------------------------------
  // Profile (always the logged-in user's own id, never an id from the request)
  // ---------------------------------------------------------------------------
  async findById(id) {
    const result = await query(
      `SELECT ${USER_COLUMNS} FROM users WHERE id = $1`,
      [id]
    );
    return mapUserRow(result.rows[0]);
  },

  async updateProfile(id, fields) {
    const columns = { username: 'username', email: 'email', phone: 'phone' };
    const setClauses = [];
    const params = [id];
    for (const [key, column] of Object.entries(columns)) {
      if (fields[key] !== undefined) {
        params.push(fields[key]);
        setClauses.push(`${column} = $${params.length}`);
      }
    }
    if (setClauses.length === 0) return this.findById(id);

    const result = await query(
      `UPDATE users SET ${setClauses.join(', ')}
       WHERE id = $1
       RETURNING ${USER_COLUMNS}`,
      params
    );
    return mapUserRow(result.rows[0]);
  },

  async findCompanySummary(companyId) {
    const result = await query(
      'SELECT id, name, identifier FROM companies WHERE id = $1',
      [companyId]
    );
    return result.rows[0] ?? null;
  },

  async getPasswordHash(id) {
    const result = await query('SELECT password_hash FROM users WHERE id = $1', [id]);
    return result.rows[0]?.password_hash ?? null;
  },

  async updatePassword(id, passwordHash) {
    await query('UPDATE users SET password_hash = $2 WHERE id = $1', [id, passwordHash]);
  },
};
