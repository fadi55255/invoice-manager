import { query } from '../../config/pool.js';
import { containsPattern } from '../../shared/sqlSearch.js';

function mapRow(row) {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    email: row.email,
    phone: row.phone,
    nif: row.nif,
    address: row.address,
    city: row.city,
    postalCode: row.postal_code,
    invoiceCount: Number(row.invoice_count ?? 0),
    archived: row.is_archived,
    archivedAt: row.archived_at ? new Date(row.archived_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

// Company isolation: every query below is filtered by company_id.
// A contact of another company behaves exactly like a contact that does not exist.
export const contactsRepository = {
  async list(filters) {
    if (!filters.companyId) {
      throw new Error('contactsRepository.list requires filters.companyId');
    }
    const params = [filters.companyId];
    const conditions = ['c.company_id = $1'];

    if (filters.archived === 'false') {
      conditions.push('c.is_archived = FALSE');
    } else if (filters.archived === 'true') {
      conditions.push('c.is_archived = TRUE');
    }

    if (filters.type !== 'all') {
      params.push(filters.type);
      conditions.push(`c.type = $${params.length}`);
    }

    if (filters.city && filters.city.toLowerCase() !== 'all') {
      params.push(filters.city);
      conditions.push(`LOWER(c.city) = LOWER($${params.length})`);
    }

    if (filters.q) {
      params.push(containsPattern(filters.q));
      const p = `$${params.length}`;
      conditions.push(
        `(c.name ILIKE ${p} OR c.email ILIKE ${p} OR c.phone ILIKE ${p} OR c.city ILIKE ${p} OR c.nif ILIKE ${p})`
      );
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const countResult = await query(
      `SELECT COUNT(*)::text AS total FROM contacts c ${whereClause}`,
      params
    );
    const total = Number(countResult.rows[0]?.total ?? 0);

    const offset = (filters.page - 1) * filters.limit;
    const listParams = [...params, filters.limit, offset];
    const limitParam = `$${params.length + 1}`;
    const offsetParam = `$${params.length + 2}`;

    const rowsResult = await query(
      `SELECT
         c.*,
         COUNT(i.id) FILTER (WHERE i.status <> 'void') AS invoice_count
       FROM contacts c
       LEFT JOIN invoices i ON i.contact_id = c.id AND i.company_id = c.company_id
       ${whereClause}
       GROUP BY c.id
       ORDER BY c.created_at DESC
       LIMIT ${limitParam} OFFSET ${offsetParam}`,
      listParams
    );

    const tabCountsResult = await query(
      `SELECT
         COUNT(*) FILTER (WHERE is_archived = FALSE)::text AS all_active,
         COUNT(*) FILTER (WHERE is_archived = FALSE AND type = 'client')::text AS clients,
         COUNT(*) FILTER (WHERE is_archived = FALSE AND type = 'fournisseur')::text AS fournisseurs,
         COUNT(*) FILTER (WHERE is_archived = TRUE)::text AS archived
       FROM contacts
       WHERE company_id = $1`,
      [filters.companyId]
    );

    const citiesResult = await query(
      `SELECT DISTINCT city FROM contacts
       WHERE company_id = $1 AND trim(city) <> ''
       ORDER BY city ASC`,
      [filters.companyId]
    );

    const tc = tabCountsResult.rows[0];

    return {
      data: rowsResult.rows.map(mapRow),
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filters.limit)),
      },
      counts: {
        all: Number(tc?.all_active ?? 0),
        client: Number(tc?.clients ?? 0),
        fournisseur: Number(tc?.fournisseurs ?? 0),
        archived: Number(tc?.archived ?? 0),
      },
      cities: citiesResult.rows.map((r) => r.city),
    };
  },

  async findById(companyId, id) {
    const result = await query(
      `SELECT
         c.*,
         COUNT(i.id) FILTER (WHERE i.status <> 'void') AS invoice_count
       FROM contacts c
       LEFT JOIN invoices i ON i.contact_id = c.id AND i.company_id = c.company_id
       WHERE c.company_id = $1 AND c.id = $2
       GROUP BY c.id`,
      [companyId, id]
    );
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  },

  async findActiveByEmail(companyId, email, excludeId) {
    const params = [companyId, email.toLowerCase()];
    let sql = `SELECT id FROM contacts
               WHERE company_id = $1 AND LOWER(email) = $2 AND is_archived = FALSE`;
    if (excludeId) {
      params.push(excludeId);
      sql += ` AND id <> $3`;
    }
    const result = await query(sql, params);
    return result.rows[0] ?? null;
  },

  async create(companyId, input, actorId) {
    const result = await query(
      `INSERT INTO contacts (
         type, name, email, phone, nif, address, city, postal_code, created_by, updated_by, company_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $10)
       RETURNING *, 0 AS invoice_count`,
      [
        input.type,
        input.name,
        input.email,
        input.phone,
        input.nif,
        input.address,
        input.city,
        input.postalCode,
        actorId ?? null,
        companyId,
      ]
    );
    return mapRow(result.rows[0]);
  },

  async update(companyId, id, input, actorId) {
    const columnMap = {
      type: 'type',
      name: 'name',
      email: 'email',
      phone: 'phone',
      nif: 'nif',
      address: 'address',
      city: 'city',
      postalCode: 'postal_code',
    };

    const setClauses = [];
    const params = [];

    for (const [key, column] of Object.entries(columnMap)) {
      const value = input[key];
      if (value !== undefined) {
        params.push(value);
        setClauses.push(`${column} = $${params.length}`);
      }
    }

    if (actorId) {
      params.push(actorId);
      setClauses.push(`updated_by = $${params.length}`);
    }

    if (setClauses.length === 0) {
      return this.findById(companyId, id);
    }

    params.push(id);
    const idParam = `$${params.length}`;
    params.push(companyId);
    const companyParam = `$${params.length}`;

    const result = await query(
      `UPDATE contacts
       SET ${setClauses.join(', ')}
       WHERE id = ${idParam} AND company_id = ${companyParam}
       RETURNING *,
         (SELECT COUNT(*) FROM invoices i WHERE i.contact_id = contacts.id AND i.company_id = contacts.company_id AND i.status <> 'void') AS invoice_count`,
      params
    );

    return result.rows[0] ? mapRow(result.rows[0]) : null;
  },

  async setArchived(companyId, id, archived, actorId) {
    const result = await query(
      `UPDATE contacts
       SET is_archived = $1,
           archived_at = CASE WHEN $1 THEN NOW() ELSE NULL END,
           updated_by = COALESCE($2, updated_by)
       WHERE id = $3 AND company_id = $4
       RETURNING *,
         (SELECT COUNT(*) FROM invoices i WHERE i.contact_id = contacts.id AND i.company_id = contacts.company_id AND i.status <> 'void') AS invoice_count`,
      [archived, actorId ?? null, id, companyId]
    );
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  },
};
