import { pool, query } from '../../config/pool.js';
import { calculateBalance, calculatePaid, roundMoney, toCents, fromCents } from './payment.calculations.js';


/** Most payments one CSV export can contain. */
export const PAYMENT_EXPORT_MAX_ROWS = 10000;

/**
 * WHERE clause of the payment history. Always filtered by company first; the
 * invoice and contact are joined on the same company so no data can leak.
 */
export function buildPaymentFilterWhereClause(filters) {
  if (!filters.companyId) throw new Error('payment filters require companyId');
  const params = [filters.companyId];
  const conditions = ['p.company_id = $1'];

  if (filters.dateFrom) {
    params.push(filters.dateFrom);
    conditions.push(`p.payment_date >= $${params.length}::date`);
  }
  if (filters.dateTo) {
    params.push(filters.dateTo);
    conditions.push(`p.payment_date <= $${params.length}::date`);
  }
  if (filters.method) {
    params.push(filters.method);
    conditions.push(`p.method = $${params.length}`);
  }
  if (filters.direction) {
    params.push(filters.direction);
    conditions.push(`i.direction = $${params.length}`);
  }
  if (filters.q) {
    // Escape LIKE wildcards so "%" or "_" typed by the user are searched literally.
    params.push(`%${filters.q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`);
    const ph = `$${params.length}`;
    conditions.push(
      `(i.number ILIKE ${ph} ESCAPE '\\' OR c.name ILIKE ${ph} ESCAPE '\\' OR p.reference ILIKE ${ph} ESCAPE '\\')`
    );
  }
  return { whereClause: `WHERE ${conditions.join(' AND ')}`, params };
}

const PAYMENT_FROM = `
  FROM payments p
  JOIN invoices i ON i.id = p.invoice_id AND i.company_id = p.company_id
  JOIN contacts c ON c.id = i.contact_id AND c.company_id = i.company_id
  LEFT JOIN users u ON u.id = p.recorded_by`;

const PAYMENT_COLUMNS = `
  p.id, p.invoice_id, p.amount, p.payment_date::text AS payment_date, p.method,
  p.reference, p.notes, p.created_at,
  i.number AS invoice_number, i.direction,
  c.name AS contact_name,
  u.username AS recorded_by_name`;

function mapPaymentRow(row) {
  return {
    id: row.id,
    invoiceId: row.invoice_id,
    invoiceNumber: row.invoice_number,
    direction: row.direction,
    contactName: row.contact_name,
    amount: roundMoney(row.amount),
    paymentDate: row.payment_date,
    method: row.method,
    reference: row.reference || '',
    notes: row.notes || '',
    recordedBy: row.recorded_by_name || null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

export const paymentsRepository = {
  async recordPayment(companyId, userId, data) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const invoiceResult = await client.query(
        `SELECT id, number, total, status, company_id,
                due_date < CURRENT_DATE AS is_overdue,
                void_status
         FROM invoices
         WHERE id = $1 AND company_id = $2
         FOR UPDATE`,
        [data.invoice_id, companyId]
      );
      if (invoiceResult.rowCount === 0) {
        await client.query('ROLLBACK');
        return { kind: 'not_found' };
      }

      const invoice = invoiceResult.rows[0];
      if (invoice.void_status === 'pending') {
        await client.query('ROLLBACK');
        return { kind: 'pending' };
      }
      if (['draft', 'paid', 'void'].includes(invoice.status)) {
        await client.query('ROLLBACK');
        return { kind: 'status', status: invoice.status };
      }

      const paymentsResult = await client.query(
        `SELECT amount FROM payments WHERE invoice_id = $1 AND company_id = $2`,
        [invoice.id, companyId]
      );
      const existing = paymentsResult.rows.map((row) => Number(row.amount));
      const remaining = calculateBalance(Number(invoice.total), existing);
      const amount = roundMoney(data.amount);

      if (toCents(amount) > toCents(remaining)) {
        await client.query('ROLLBACK');
        return { kind: 'over_balance', remaining };
      }

      const inserted = await client.query(
        `INSERT INTO payments
           (invoice_id, amount, payment_date, method, reference, notes, recorded_by, company_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, invoice_id, amount, payment_date, method, reference, notes, recorded_by, created_at, company_id`,
        [invoice.id, amount, data.payment_date, data.method,
         data.reference || '', data.notes || '', userId, companyId]
      );

      const allPayments = [...existing, amount];
      const paid = calculatePaid(allPayments);
      const balance = calculateBalance(Number(invoice.total), allPayments);
      const nextStatus =
        toCents(balance) === 0n
          ? 'paid'
          : invoice.is_overdue
            ? 'overdue'
            : 'partially_paid';
      await client.query(
        `UPDATE invoices SET paid_amount = $1, status = $2, updated_by = $3, updated_at = NOW()
         WHERE id = $4 AND company_id = $5`,
        [paid, nextStatus, userId, invoice.id, companyId]
      );

      await client.query('COMMIT');
      const row = inserted.rows[0];
      return {
        kind: 'created',
        payment: {
          id: row.id,
          invoiceId: row.invoice_id,
          amount: Number(row.amount),
          paymentDate: String(row.payment_date).slice(0, 10),
          method: row.method,
          reference: row.reference,
          notes: row.notes,
          recordedBy: row.recorded_by,
          createdAt: row.created_at,
        },
        balance,
        paid,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  /** One page of the payment history, newest first, with totals of all matching payments. */
  async listPayments(filters) {
    const { whereClause, params } = buildPaymentFilterWhereClause(filters);
    const totals = await query(
      `SELECT COUNT(*)::int AS count,
              COALESCE(SUM(p.amount) FILTER (WHERE i.direction = 'vente'), 0)::text AS received,
              COALESCE(SUM(p.amount) FILTER (WHERE i.direction = 'achat'), 0)::text AS paid_out
       ${PAYMENT_FROM}
       ${whereClause}`,
      params
    );
    const offset = (filters.page - 1) * filters.limit;
    const rows = await query(
      `SELECT ${PAYMENT_COLUMNS}
       ${PAYMENT_FROM}
       ${whereClause}
       ORDER BY p.payment_date DESC, p.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, filters.limit, offset]
    );
    const t = totals.rows[0] || {};
    const total = Number(t.count || 0);
    return {
      data: rows.rows.map(mapPaymentRow),
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filters.limit)),
      },
      summary: { count: total, received: roundMoney(t.received || 0), paidOut: roundMoney(t.paid_out || 0) },
    };
  },

  /** Every payment matching the filters (no pagination), for the CSV export. */
  async listPaymentsForExport(filters) {
    const { whereClause, params } = buildPaymentFilterWhereClause(filters);
    const rows = await query(
      `SELECT ${PAYMENT_COLUMNS}
       ${PAYMENT_FROM}
       ${whereClause}
       ORDER BY p.payment_date DESC, p.created_at DESC
       LIMIT $${params.length + 1}`,
      [...params, PAYMENT_EXPORT_MAX_ROWS + 1]
    );
    const data = rows.rows.map(mapPaymentRow);
    return {
      data: data.slice(0, PAYMENT_EXPORT_MAX_ROWS),
      truncated: data.length > PAYMENT_EXPORT_MAX_ROWS,
    };
  },

  async getOverview(companyId) {
    const result = await query(
      `SELECT i.id, i.number, i.total, i.status,
              COALESCE(SUM(p.amount), 0) AS paid
       FROM invoices i
       LEFT JOIN payments p ON p.invoice_id = i.id AND p.company_id = i.company_id
       WHERE i.company_id = $1
       GROUP BY i.id, i.number, i.total, i.status
       ORDER BY i.issue_date DESC, i.created_at DESC`,
      [companyId]
    );

    const rows = result.rows.map((row) => {
      const total = roundMoney(row.total);
      const paid = roundMoney(row.paid);
      return {
        invoiceId: row.id,
        invoiceNumber: row.number,
        total,
        paid,
        remaining: roundMoney(Math.max(0, total - paid)),
        status: row.status,
      };
    });

    return {
      total: roundMoney(rows.reduce((sum, row) => sum + row.total, 0)),
      paid: roundMoney(rows.reduce((sum, row) => sum + row.paid, 0)),
      remaining: roundMoney(rows.reduce((sum, row) => sum + row.remaining, 0)),
      invoices: rows,
    };
  },

  async listPayableInvoices(companyId) {
    const result = await query(
      `SELECT i.id, i.number, i.total, i.status,
              COALESCE(SUM(p.amount), 0) AS paid
       FROM invoices i
       LEFT JOIN payments p ON p.invoice_id = i.id AND p.company_id = i.company_id
       WHERE i.company_id = $1
       GROUP BY i.id, i.number, i.total, i.status
       HAVING i.status IN ('sent', 'partially_paid', 'overdue')
          AND i.total - COALESCE(SUM(p.amount), 0) > 0
       ORDER BY i.issue_date DESC`,
      [companyId]
    );
    return result.rows.map((row) => {
      const total = roundMoney(row.total);
      const paid = roundMoney(row.paid);
      return {
        id: row.id,
        number: row.number,
        total,
        paid,
        remaining: roundMoney(total - paid),
        status: row.status,
      };
    });
  },
};
