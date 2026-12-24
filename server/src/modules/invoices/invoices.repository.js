import { pool, query } from '../../config/pool.js';
import { nextInvoiceNumber } from './invoice.numbering.js';
import { INVOICE_STATUS_METADATA, assertCanTransition } from '../../shared/invoiceStatuses.js';
import { AppError } from '../../shared/errors.js';
import { containsPattern } from '../../shared/sqlSearch.js';

function toIsoDate(val) {
  if (val instanceof Date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${val.getFullYear()}-${pad(val.getMonth() + 1)}-${pad(val.getDate())}`;
  }
  return String(val).slice(0, 10);
}

function toTimestampIso(val) {
  if (val instanceof Date) return val.toISOString();
  return val ? String(val) : null;
}

function mapInvoiceRow(row) {
  const isPurchase = row.direction === 'achat';
  return {
    id: row.id,
    number: row.number,
    supplierReference: row.supplier_reference || null,
    contactId: row.contact_id,
    contactName: row.contact_name,
    contactEmail: row.contact_email,
    direction: row.direction,
    directionTag: isPurchase ? 'PURCHASE' : 'SALES',
    remindersAllowed: !isPurchase,
    archived: Boolean(row.is_archived),
    category: row.direction,
    createdAt: toIsoDate(row.issue_date),
    dueDate: toIsoDate(row.due_date),
    subtotal: Number(row.subtotal),
    taxTotal: Number(row.tax_total),
    total: Number(row.total),
    paidAmount: Number(row.paid_amount),
    balance: Number(row.balance),
    status: row.status,
    statusLabel: INVOICE_STATUS_METADATA[row.status]?.labelFr || row.status,
    voidReason: row.void_reason,
  };
}

/** Most invoices one CSV export can contain. */
export const EXPORT_MAX_ROWS = 10000;

const SORT_COLUMNS = {
  createdAt: 'i.issue_date',
  dueDate: 'i.due_date',
  total: 'i.total',
  balance: 'i.balance',
  number: 'i.number',
};

export function buildInvoiceFilterWhereClause(filters) {
  if (!filters.companyId) {
    throw new Error('invoicesRepository.list requires filters.companyId');
  }

  const params = [filters.companyId];
  const conditions = ['i.company_id = $1'];
  const dateColumn = filters.dateField === 'dueDate' ? 'i.due_date' : 'i.issue_date';

  if (filters.statuses && filters.statuses.length > 0) {
    params.push(filters.statuses);
    conditions.push(`i.status = ANY($${params.length}::text[])`);
  }

  if (filters.direction) {
    params.push(filters.direction);
    conditions.push(`i.direction = $${params.length}`);
  }

  if (filters.contactId) {
    params.push(filters.contactId);
    conditions.push(`i.contact_id = $${params.length}`);
  }

  if (filters.q) {
    params.push(containsPattern(filters.q));
    const p = `$${params.length}`;
    conditions.push(
      `(i.number ILIKE ${p} OR COALESCE(i.supplier_reference, '') ILIKE ${p} OR c.name ILIKE ${p} OR c.email ILIKE ${p})`
    );
  }

  if (filters.dateFrom) {
    params.push(filters.dateFrom);
    conditions.push(`${dateColumn} >= $${params.length}::date`);
  }

  if (filters.dateTo) {
    params.push(filters.dateTo);
    conditions.push(`${dateColumn} <= $${params.length}::date`);
  }

  if (filters.period === 'this_month') {
    conditions.push(
      `date_trunc('month', ${dateColumn}) = date_trunc('month', CURRENT_DATE)`
    );
  } else if (filters.period === 'last_month') {
    conditions.push(
      `date_trunc('month', ${dateColumn}) = date_trunc('month', CURRENT_DATE - INTERVAL '1 month')`
    );
  } else if (filters.period === 'quarter') {
    conditions.push(`${dateColumn} >= CURRENT_DATE - INTERVAL '3 months'`);
  }

  return {
    whereClause: `WHERE ${conditions.join(' AND ')}`,
    params,
  };
}

export const invoicesRepository = {
  async setArchived(companyId, id, archived) {
    const result = await query(
      `UPDATE invoices
       SET is_archived = $1
       WHERE company_id = $2 AND id = $3
       RETURNING id`,
      [archived, companyId, id]
    );
    if (!result.rows[0]) throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
  },

  async requestVoid(companyId, id, userId, reason) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `SELECT status, void_status
         FROM invoices
         WHERE id = $1 AND company_id = $2
         FOR UPDATE`,
        [id, companyId]
      );
      if (result.rowCount === 0) {
        await client.query('ROLLBACK');
        throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
      }

      const invoice = result.rows[0];
      if (invoice.status === 'void' || invoice.status === 'paid') {
        await client.query('ROLLBACK');
        throw new AppError(
          400,
          'Une facture payÃ©e ou annulÃ©e ne peut pas Ãªtre annulÃ©e.',
          'INVOICE_CANNOT_BE_VOIDED'
        );
      }
      if (invoice.void_status === 'pending') {
        await client.query('ROLLBACK');
        throw new AppError(
          409,
          'Une demande dâ€™annulation est dÃ©jÃ  en attente.',
          'VOID_REQUEST_PENDING'
        );
      }

      await client.query(
        `UPDATE invoices
         SET void_status = 'pending',
             void_reason = $1,
             void_requested_by = $2,
             void_requested_at = NOW(),
             void_rejection_reason = NULL,
             updated_by = $2,
             updated_at = NOW()
         WHERE id = $3 AND company_id = $4`,
        [reason, userId, id, companyId]
      );
      await client.query('COMMIT');
      return { id };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  async approveVoid(companyId, id, userId, reason) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `SELECT status, void_status, void_reason
         FROM invoices
         WHERE id = $1 AND company_id = $2
         FOR UPDATE`,
        [id, companyId]
      );
      if (result.rowCount === 0) {
        await client.query('ROLLBACK');
        throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
      }

      const invoice = result.rows[0];
      if (invoice.status === 'void' || invoice.status === 'paid') {
        await client.query('ROLLBACK');
        throw new AppError(
          400,
          'Une facture payÃ©e ou annulÃ©e ne peut pas Ãªtre annulÃ©e.',
          'INVOICE_CANNOT_BE_VOIDED'
        );
      }

      const finalReason =
        invoice.void_status === 'pending' ? invoice.void_reason : reason?.trim();
      if (!finalReason) {
        await client.query('ROLLBACK');
        throw new AppError(
          400,
          'Un motif dâ€™annulation est obligatoire.',
          'VOID_REASON_REQUIRED'
        );
      }

      assertCanTransition(invoice.status, 'void');
      await client.query(
        `UPDATE invoices
         SET status = 'void',
             void_status = 'approved',
             void_reason = $1,
             void_approved_by = $2,
             void_approved_at = NOW(),
             voided_at = NOW(),
             updated_by = $2,
             updated_at = NOW()
         WHERE id = $3 AND company_id = $4`,
        [finalReason, userId, id, companyId]
      );
      await client.query('COMMIT');
      return { id };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  async rejectVoid(companyId, id, userId, rejectionReason) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `SELECT status, void_status
         FROM invoices
         WHERE id = $1 AND company_id = $2
         FOR UPDATE`,
        [id, companyId]
      );
      if (result.rowCount === 0) {
        await client.query('ROLLBACK');
        throw new AppError(404, 'Facture introuvable.', 'INVOICE_NOT_FOUND');
      }
      if (result.rows[0].void_status !== 'pending') {
        await client.query('ROLLBACK');
        throw new AppError(
          409,
          'Aucune demande dâ€™annulation en attente pour cette facture.',
          'VOID_REQUEST_NOT_PENDING'
        );
      }

      await client.query(
        `UPDATE invoices
         SET void_status = 'rejected',
             void_rejection_reason = $1,
             void_approved_by = $2,
             void_approved_at = NOW(),
             updated_by = $2,
             updated_at = NOW()
         WHERE id = $3 AND company_id = $4`,
        [rejectionReason?.trim() || null, userId, id, companyId]
      );
      await client.query('COMMIT');
      return { id };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  async sendInvoice(companyId, id, userId, deliver) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `SELECT i.id, i.number, i.direction, i.status, i.void_status,
                i.issue_date, i.due_date, i.total,
                i.due_date < CURRENT_DATE AS is_overdue, i.balance > 0 AS has_balance,
                c.name AS contact_name, c.email AS contact_email
         FROM invoices i
         JOIN contacts c ON c.id = i.contact_id AND c.company_id = i.company_id
         WHERE i.id = $1 AND i.company_id = $2
         FOR UPDATE OF i`,
        [id, companyId]
      );
      if (result.rowCount === 0) {
        await client.query('ROLLBACK');
        return { kind: 'not_found' };
      }

      const invoice = result.rows[0];
      if (invoice.direction !== 'vente') {
        await client.query('ROLLBACK');
        return { kind: 'not_sales' };
      }
      if (invoice.status === 'void') {
        await client.query('ROLLBACK');
        return { kind: 'void' };
      }
      if (invoice.void_status === 'pending') {
        await client.query('ROLLBACK');
        return { kind: 'pending' };
      }
      if (invoice.status !== 'draft') {
        await client.query('ROLLBACK');
        return { kind: 'status', status: invoice.status };
      }

      const email = String(invoice.contact_email || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        await client.query('ROLLBACK');
        return { kind: 'invalid_email' };
      }

      // Drafts are never overdue. Mark as sent first; the overdue job can
      // transition it after issuance when its due date has already passed.
      const nextStatus = 'sent';
      assertCanTransition(invoice.status, nextStatus);

      if (deliver) {
        await deliver({
          number: invoice.number,
          customerName: invoice.contact_name,
          customerEmail: email,
          issueDate: toIsoDate(invoice.issue_date),
          dueDate: toIsoDate(invoice.due_date),
          total: Number(invoice.total),
        });
      }

      const updateResult = await client.query(
        `UPDATE invoices
         SET status = $1, sent_at = NOW(), updated_by = $2, updated_at = NOW()
         WHERE id = $3 AND company_id = $4 AND status = 'draft'
         RETURNING id, number, status, sent_at`,
        [nextStatus, userId, id, companyId]
      );

      await client.query('COMMIT');
      return {
        kind: 'sent',
        invoice: updateResult.rows[0],
        to: email,
        total: Number(invoice.total),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  async createDraft(companyId, data, userId) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const contactType = data.direction === 'achat' ? 'fournisseur' : 'client';
      const contact = await client.query(
        `SELECT id FROM contacts
         WHERE id = $1 AND type = $2 AND is_archived = FALSE AND company_id = $3`,
        [data.contactId, contactType, companyId]
      );
      if (contact.rowCount === 0) {
        await client.query('ROLLBACK');
        return null;
      }

      const number = await nextInvoiceNumber(client, data.direction, data.issueDate, companyId);
      const supplierReference =
        data.direction === 'achat' ? (data.supplierReference || '').trim() || null : null;

      const { rows } = await client.query(
        `INSERT INTO invoices
           (number, supplier_reference, contact_id, direction, issue_date, due_date, status,
            subtotal, tax_total, total, notes, created_by, updated_by, company_id)
         VALUES ($1, $2, $3, $4, $5, $6, 'draft', $7, $8, $9, $10, $11, $11, $12)
         RETURNING id`,
        [
          number,
          supplierReference,
          data.contactId,
          data.direction,
          data.issueDate,
          data.dueDate,
          data.subtotal,
          data.tax,
          data.total,
          data.notes,
          userId,
          companyId,
        ]
      );
      const id = rows[0].id;

      for (const [index, item] of data.items.entries()) {
        await client.query(
          `INSERT INTO invoice_items
             (invoice_id, description, quantity, unit_price, tax_rate, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [id, item.description.trim(), item.quantity, item.unitPrice, item.taxRate, index]
        );
      }

      await client.query('COMMIT');
      return { id, number };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },

  // Marks unpaid ('sent') and partially paid ('partially_paid') invoices â€” both sales and purchases â€”
  // as 'overdue' once due_date < CURRENT_DATE and balance > 0.
  async syncOverdueStatuses(companyId) {
    const result = await query(
      `UPDATE invoices
       SET status = 'overdue'
       WHERE company_id = $1
         AND status IN ('sent', 'partially_paid')
         AND due_date < CURRENT_DATE
         AND balance > 0`,
      [companyId]
    );
    return result.rowCount ?? 0;
  },

  /**
   * Every invoice matching the list filters (no pagination), in the list's sort
   * order: used by the CSV export. Capped at EXPORT_MAX_ROWS rows; `truncated`
   * says when more invoices matched.
   */
  async listForExport(filters) {
    const { whereClause, params } = buildInvoiceFilterWhereClause(filters);
    const sortCol = SORT_COLUMNS[filters.sortBy] || 'i.issue_date';
    const sortDir = filters.sortOrder === 'asc' ? 'ASC' : 'DESC';
    const limitParam = `$${params.length + 1}`;

    const rowsRes = await query(
      `SELECT
         i.id, i.number, i.supplier_reference, i.contact_id,
         c.name AS contact_name, c.email AS contact_email,
         i.direction, i.issue_date, i.due_date,
         i.subtotal, i.tax_total, i.total, i.paid_amount, i.balance,
         i.status, i.void_reason, i.is_archived
       FROM invoices i
       JOIN contacts c ON c.id = i.contact_id AND c.company_id = i.company_id
       ${whereClause}
       ORDER BY ${sortCol} ${sortDir}, i.created_at DESC
       LIMIT ${limitParam}`,
      [...params, EXPORT_MAX_ROWS + 1]
    );

    const rows = rowsRes.rows.map(mapInvoiceRow);
    return {
      data: rows.slice(0, EXPORT_MAX_ROWS),
      truncated: rows.length > EXPORT_MAX_ROWS,
    };
  },

  async list(filters) {
    const { whereClause, params } = buildInvoiceFilterWhereClause(filters);

    const countRes = await query(
      `SELECT COUNT(*)::text AS total
       FROM invoices i
       JOIN contacts c ON c.id = i.contact_id AND c.company_id = i.company_id
       ${whereClause}`,
      params
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const sortCol = SORT_COLUMNS[filters.sortBy] || 'i.issue_date';
    const sortDir = filters.sortOrder === 'asc' ? 'ASC' : 'DESC';
    const offset = (filters.page - 1) * filters.limit;

    const listParams = [...params, filters.limit, offset];
    const limitParam = `$${params.length + 1}`;
    const offsetParam = `$${params.length + 2}`;

    const rowsRes = await query(
      `SELECT
         i.id,
         i.number,
         i.supplier_reference,
         i.contact_id,
         c.name AS contact_name,
         c.email AS contact_email,
         i.direction,
         i.issue_date,
         i.due_date,
         i.subtotal,
         i.tax_total,
         i.total,
         i.paid_amount,
         i.balance,
         i.status,
         i.void_reason,
         i.is_archived
       FROM invoices i
       JOIN contacts c ON c.id = i.contact_id AND c.company_id = i.company_id
       ${whereClause}
       ORDER BY ${sortCol} ${sortDir}, i.created_at DESC
       LIMIT ${limitParam} OFFSET ${offsetParam}`,
      listParams
    );

    const summaryRes = await query(
      `SELECT
         COALESCE(SUM(balance) FILTER (WHERE direction = 'vente' AND status IN ('sent', 'partially_paid', 'overdue')), 0)::text AS receivable_total,
         COALESCE(SUM(balance) FILTER (WHERE direction = 'achat' AND status IN ('sent', 'partially_paid', 'overdue')), 0)::text AS payable_total,
         COALESCE(SUM(balance) FILTER (WHERE status = 'overdue'), 0)::text AS overdue_total,
         COALESCE(SUM(total)   FILTER (WHERE status = 'paid' AND date_trunc('month', issue_date) = date_trunc('month', CURRENT_DATE)), 0)::text AS paid_this_month,
         COALESCE(SUM(total)   FILTER (WHERE status = 'partially_paid'), 0)::text AS partially_paid_total,
         COUNT(*) FILTER (WHERE status = 'draft')::text          AS draft_count,
         COUNT(*) FILTER (WHERE status = 'sent')::text           AS sent_count,
         COUNT(*) FILTER (WHERE status = 'partially_paid')::text AS partially_paid_count,
         COUNT(*) FILTER (WHERE status = 'paid')::text           AS paid_count,
         COUNT(*) FILTER (WHERE status = 'overdue')::text        AS overdue_count,
         COUNT(*) FILTER (WHERE status = 'void')::text           AS void_count
       FROM invoices
       WHERE company_id = $1`,
      [filters.companyId]
    );

    const s = summaryRes.rows[0];

    const invoiceIds = rowsRes.rows.map((row) => row.id);
    const itemRes = invoiceIds.length
      ? await query(
          `SELECT invoice_id, id, description, quantity, unit_price, tax_rate, line_total, line_tax
           FROM invoice_items WHERE invoice_id = ANY($1::uuid[])
           ORDER BY invoice_id, sort_order, id`,
          [invoiceIds]
        )
      : { rows: [] };
    const itemsByInvoice = new Map();
    for (const item of itemRes.rows) {
      const items = itemsByInvoice.get(item.invoice_id) || [];
      items.push({ id: item.id, description: item.description, quantity: Number(item.quantity), unitPrice: Number(item.unit_price), taxRate: Number(item.tax_rate), lineTotal: Number(item.line_total), lineTax: Number(item.line_tax) });
      itemsByInvoice.set(item.invoice_id, items);
    }

    return {
      data: rowsRes.rows.map((row) => ({ ...mapInvoiceRow(row), items: itemsByInvoice.get(row.id) || [] })),
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filters.limit)),
      },
      summary: {
        receivableTotal: Number(s?.receivable_total ?? 0),
        payableTotal: Number(s?.payable_total ?? 0),
        overdueTotal: Number(s?.overdue_total ?? 0),
        paidThisMonth: Number(s?.paid_this_month ?? 0),
        partiallyPaidTotal: Number(s?.partially_paid_total ?? 0),
        statusCounts: {
          draft: Number(s?.draft_count ?? 0),
          sent: Number(s?.sent_count ?? 0),
          partially_paid: Number(s?.partially_paid_count ?? 0),
          paid: Number(s?.paid_count ?? 0),
          overdue: Number(s?.overdue_count ?? 0),
          void: Number(s?.void_count ?? 0),
        },
      },
    };
  },

  async findByIdWithDetails(companyId, id) {
    const invRes = await query(
      `SELECT
         i.id, i.number, i.supplier_reference, i.contact_id, c.name AS contact_name, c.email AS contact_email,
         i.direction, i.issue_date, i.due_date, i.subtotal, i.tax_total, i.total,
         i.paid_amount, i.balance, i.status, i.void_reason, i.is_archived,
         i.sent_at, i.void_status, i.void_requested_by, i.void_requested_at,
         i.void_approved_by, i.void_approved_at, i.void_rejection_reason, i.voided_at,
         i.created_by, i.updated_by, i.created_at, i.updated_at,
         c.id AS contact_id_full, c.type AS contact_type, c.name AS contact_full_name,
         c.email AS contact_full_email, c.phone AS contact_phone, c.nif AS contact_nif,
         c.address AS contact_address, c.city AS contact_city, c.postal_code AS contact_postal_code,
         co.id AS company_id_full, co.name AS company_name, co.identifier AS company_identifier,
         co.address AS company_address, co.city AS company_city, co.postal_code AS company_postal_code,
         co.country AS company_country, co.phone AS company_phone, co.email AS company_email,
         co.tax_id AS company_tax_id, co.logo_url AS company_logo_url,
         vr.username AS void_requested_by_username, vr.email AS void_requested_by_email,
         va.username AS void_approved_by_username, va.email AS void_approved_by_email,
         cb.username AS created_by_username, cb.email AS created_by_email
       FROM invoices i
       JOIN contacts c ON c.id = i.contact_id AND c.company_id = i.company_id
       JOIN companies co ON co.id = i.company_id
       LEFT JOIN users vr ON vr.id = i.void_requested_by AND vr.company_id = i.company_id
       LEFT JOIN users va ON va.id = i.void_approved_by AND va.company_id = i.company_id
       LEFT JOIN users cb ON cb.id = i.created_by AND cb.company_id = i.company_id
       WHERE i.id = $1 AND i.company_id = $2`,
      [id, companyId]
    );
    if (!invRes.rows[0]) return null;

    const [itemsRes, paymentsRes, activityRes] = await Promise.all([
      query(
        `SELECT ii.id, ii.description, ii.quantity, ii.unit_price, ii.tax_rate, ii.line_total, ii.line_tax
         FROM invoice_items ii
         JOIN invoices i ON i.id = ii.invoice_id
         WHERE ii.invoice_id = $1 AND i.company_id = $2
         ORDER BY ii.sort_order ASC, ii.id ASC`,
        [id, companyId]
      ),
      query(
        `SELECT id, amount, payment_date, method, reference, notes, created_at
         FROM payments
         WHERE invoice_id = $1 AND company_id = $2
         ORDER BY payment_date DESC, created_at DESC`,
        [id, companyId]
      ),
      query(
        `SELECT id, action, actor_id, actor_email, actor_role, metadata, created_at
         FROM activity_logs
         WHERE company_id = $1 AND entity_type = 'invoice' AND entity_id = $2
         ORDER BY created_at DESC`,
        [companyId, id]
      ),
    ]);

    const row = invRes.rows[0];
    return {
      ...mapInvoiceRow(row),
      sentAt: toTimestampIso(row.sent_at),
      voidStatus: row.void_status || 'none',
      voidRequestedBy: row.void_requested_by,
      voidRequestedAt: toTimestampIso(row.void_requested_at),
      voidRequestedByUser: row.void_requested_by ? {
        id: row.void_requested_by,
        username: row.void_requested_by_username,
        email: row.void_requested_by_email,
      } : null,
      voidApprovedBy: row.void_approved_by,
      voidApprovedAt: toTimestampIso(row.void_approved_at),
      voidApprovedByUser: row.void_approved_by ? {
        id: row.void_approved_by,
        username: row.void_approved_by_username,
        email: row.void_approved_by_email,
      } : null,
      voidRejectionReason: row.void_rejection_reason,
      voidedAt: toTimestampIso(row.voided_at),
      createdBy: row.created_by,
      createdAt: toTimestampIso(row.created_at) || toIsoDate(row.issue_date),
      updatedBy: row.updated_by,
      updatedAt: toTimestampIso(row.updated_at),
      createdByUser: row.created_by ? {
        id: row.created_by,
        username: row.created_by_username,
        email: row.created_by_email,
      } : null,
      contact: {
        id: row.contact_id_full,
        type: row.contact_type,
        name: row.contact_full_name,
        email: row.contact_full_email,
        phone: row.contact_phone,
        nif: row.contact_nif,
        address: row.contact_address,
        city: row.contact_city,
        postalCode: row.contact_postal_code,
      },
      issueDate: toIsoDate(row.issue_date),
      company: {
        id: row.company_id_full,
        name: row.company_name,
        identifier: row.company_identifier,
        address: row.company_address,
        city: row.company_city,
        postalCode: row.company_postal_code,
        country: row.company_country,
        phone: row.company_phone,
        email: row.company_email,
        taxId: row.company_tax_id,
        nif: row.company_tax_id,
        logoUrl: row.company_logo_url,
      },
      items: itemsRes.rows.map((r) => ({
        id: r.id,
        description: r.description,
        quantity: Number(r.quantity),
        unitPrice: Number(r.unit_price),
        taxRate: Number(r.tax_rate),
        lineTotal: Number(r.line_total),
        lineTax: Number(r.line_tax),
      })),
      payments: paymentsRes.rows.map((p) => ({
        id: p.id,
        amount: Number(p.amount),
        paymentDate: toIsoDate(p.payment_date),
        method: p.method,
        reference: p.reference,
        notes: p.notes,
      })),
      activity_logs: activityRes.rows.map((a) => ({
        id: a.id,
        action: a.action,
        actorId: a.actor_id,
        actorEmail: a.actor_email,
        actorRole: a.actor_role,
        metadata: a.metadata,
        createdAt: a.created_at,
      })),
    };
  },
};
